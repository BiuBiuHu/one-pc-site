---
title: LuckyCat 微信接入技术架构
date: 2026-12-10
excerpt: 招财猫把个人微信接到自研 ClawBot / iLink 通道：对话、识图改仓与网页顾问共用外层 agent，日更和盯盘走同一 WeChatChannel 出站。
category: Agent 开发
lang: zh
series: Agent 实战
seriesOrder: 19
---

工程师视角：对照 `@tencent-weixin/openclaw-weixin` 的 **自研 ClawBot / iLink** 通道（不依赖 OpenClaw Gateway），把个人微信接到招财猫账号；对话、识图改仓与网页顾问共用外层 agent 栈；日更/盯盘走同一 `WeChatChannel` 出站。

**事实基准：** `origin/main` @ `691cd2e`（2026-12-08 21:33 Asia/Shanghai）。代码片段均摘自该 tip，路径为仓库相对路径 `src/...` / `backend/...`，行号与 `git show 691cd2e:…` 一致。未合入 main 的能力在文末标注「未合入」。不含密钥、token 真值、真实持仓、内网凭证。

---

## 0. 关键模块路径

| 职责 | 路径 |
|------|------|
| iLink 协议 / 扫码 / getupdates / sendmessage | `src/luckycat/weixin_clawbot.py` |
| 微信顾问短答、history、pending、限频 | `src/luckycat/weixin_advisor.py` |
| CDN 下载 + AES-128-ECB 解密 | `src/luckycat/weixin_media.py` |
| 会话临时图 | `src/luckycat/image_session.py` |
| 外层工具循环 `run_outer_agent` | `src/luckycat/outer_agent.py` |
| `image_recognize` / `update_portfolio` / `undo_portfolio` | `src/luckycat/portfolio_tools.py` |
| 工具分发 | `src/luckycat/agent_tools.py` |
| 网页顾问入口（共用 outer） | `src/luckycat/chat_runner.py` |
| 推送抽象 + 卖出升级推送 | `src/luckycat/notify.py` |
| 推送渠道设置 | `src/luckycat/notify_settings.py` |
| 日更 cron | `src/luckycat/daily_job.py` |
| 盘中盯盘 | `src/luckycat/intraday_watch.py` |
| API lifespan + 扫码路由 | `backend/app/main.py` |
| 设置页扫码 UI | `web/src/views/SettingsView.tsx` |
| 日更脚本 / systemd | `scripts/run-daily.sh`、`deploy/systemd/luckycat-daily.*`、`luckycat-watch.service` |

**落盘（不进 git）：**

- 凭据：`INTERNAL/notify/weixin_users/<owner>/weixin_clawbot.json`（站长 INTERNAL 下按账号隔离；含 `bot_token` / `user_id` / `context_token` / `get_updates_buf`）
- 绑定索引：`INTERNAL/notify/weixin_bind_index.json`（`weixin_user_id → owner`）
- 微信会话：`INTERNAL/conversations/wx-<owner>/messages.ndjson` + `meta.json`（含 `pending_portfolio_update`）
- 推送去重：`INTERNAL/alerts/wechat_push_dedupe.json`
- 临时图：`INTERNAL/tmp/session_images/`（TTL 约 30min，处理后删除）

---

## 1. 总体架构（C4 风格组件）

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontSize":"14px","fontFamily":"PingFang SC,Microsoft YaHei,sans-serif","primaryColor":"#eef2ff","primaryBorderColor":"#c7d2fe","secondaryColor":"#f8fafc","tertiaryColor":"#ecfdf5","lineColor":"#94a3b8","textColor":"#0f172a"}}}%%
flowchart TB
  subgraph EXT["外部系统"]
    direction LR
    U(["投资者<br/>手机微信 · 网页控制台"])
    IL["微信 iLink<br/>扫码 · getupdates · send"]
    CDN["微信 CDN<br/>加密图片"]
    LLM["LLM API<br/>工具循环 · 识图 · 短答"]
  end

  subgraph LC["LuckyCat API 进程"]
    direction TB
    WEB["Web SPA<br/>设置页扫码 · 持仓 · 对话"]
    API["FastAPI<br/>扫码 API · lifespan"]
    CLAW["weixin_clawbot<br/>协议 · 凭据 · 入站监督 · 出站"]
    ADV["weixin_advisor<br/>短答 · history · pending · 限频"]
    MED["weixin_media<br/>CDN 下载 · AES 解密"]
    OUT["outer_agent + tools<br/>与网页共用 run_outer_agent"]
    NTF["notify.WeChatChannel<br/>日更 / 盯盘 / 测试推送"]
    FS[("INTERNAL 落盘<br/>凭据 · 会话 · 持仓 · dedupe")]
  end

  subgraph JOB["定时进程（独立 systemd）"]
    direction LR
    DLY["run-daily<br/>daily_job"]
    WCH["watch-loop<br/>intraday_watch"]
  end

  U --> WEB
  U -.-> IL
  WEB --> API
  API --> CLAW
  CLAW <-->|长轮询 · sendmessage| IL
  CLAW --> MED
  MED --> CDN
  CLAW --> ADV
  ADV --> OUT
  OUT --> LLM
  OUT --> FS
  ADV --> FS
  CLAW --> FS
  DLY --> NTF
  WCH --> NTF
  NTF --> CLAW

  classDef ext fill:#f8fafc,stroke:#cbd5e1,color:#334155
  classDef job fill:#fffbeb,stroke:#fcd34d,color:#92400e
  class IL,CDN,LLM ext
  class DLY,WCH job
```

### 组件职责（原理）

1. **`weixin_clawbot`**：唯一 iLink 边界。扫码拿到 `bot_token`/`ilink_user_id`；入站监督器按「已连接账号」起线程长轮询 `getupdates`；出站统一 `send_text_message`（需 `context_token`）。
2. **`weixin_advisor`**：通道适配层。稳定 `conversation_id=wx-<owner>`；拼 history / pending；调 `run_outer_agent`；再用快路径生成短答（故意避开完整 LangGraph 持仓复盘，避免微信侧 80s+）。
3. **`weixin_media`**：图片密文 → 明文字节；密钥来自 `image_item.aeskey`（32 hex）或 `media.aes_key`（b64）。
4. **`outer_agent` + `portfolio_tools`**：与网页 `chat_runner` 同一套工具语义；微信额外传入 `history` 与 `pending_update`。
5. **`notify.WeChatChannel`**：provider=`openclaw-weixin` 时走 clawbot；其它 provider（Server酱等）只推不聊。
6. **定时进程**：与 API 进程分离；共用凭据文件与 dedupe，不共用入站线程。

---

## 2. 鉴权与账号绑定

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontSize":"14px","actorBkg":"#eef2ff","actorBorder":"#c7d2fe","actorTextColor":"#0f172a","signalColor":"#64748b","noteBkgColor":"#f8fafc","noteBorderColor":"#e2e8f0"}}}%%
sequenceDiagram
  autonumber
  box LightBlue 控制台
    actor U as 用户
    participant Web as SettingsView
    participant API as FastAPI
  end
  box FloralWhite iLink 边界
    participant WC as weixin_clawbot
    participant IL as iLink
  end

  U->>Web: 已登录正式账号
  Web->>API: POST /notify/weixin/login/start
  API->>WC: assert_weixin_owner_allowed
  WC->>IL: get_bot_qrcode
  IL-->>WC: qrcode + img
  WC-->>Web: session_id + qrcode_url
  loop 长轮询
    Web->>API: POST login/poll
    API->>WC: poll_qrcode_status
    WC->>IL: get_qrcode_status
    IL-->>WC: wait / verify / confirmed
  end
  Note over WC: confirmed：落盘凭据 · bind_weixin_to_owner
  WC->>WC: wake_inbound_supervisor
  U->>IL: 微信里先发一条任意消息
  Note over WC: 入站带回 context_token<br/>ready_to_push · 顾问可回发
```

**原理要点：**

- **游客拒绝：** `assert_weixin_owner_allowed` 拦截 `guest/anonymous`；`notify_blocked_for_guest` 拦截推送。
- **一对一绑定：** `weixin_bind_index.json` 保证同一微信 id 只映射一个 LuckyCat owner；扫码时清掉旧映射。
- **租户映射：** `resolve_tenant_for_owner` —— 邮箱多用户 id（`u…`/`g…`）原样作租户；站长用户名落到 `tenant.OWNER`。入站后台线程用 `tenant.use(tid)`，避免严格模式下写错库。
- **会话门闩：** 仅有 `bot_token` 不够推送；必须曾收到用户消息写入 `context_token`。缺则 `send_alert_text` 返回「需先给 bot 发一条消息」，设置页 `need_user_message`。
- **过期：** iLink `ret/errcode=-14` 或 stale 文案 → `mark_session_expired`（清 token，保留 user 提示字段）→ 设置页 `needs_relogin`。

### 2.1 关键代码：API lifespan 与扫码落盘

`backend/app/main.py` lifespan 启动入站监督器；扫码 API 见 `api_weixin_login_start` / `api_weixin_login_poll`（约 1361–1405 行）。

`backend/app/main.py`（171–207 行）

```python
async def lifespan(app: FastAPI):
    from luckycat import auth as luckycat_auth
    # ... 多用户 strict / guest purge / follow sync ...
    try:
        from luckycat.weixin_clawbot import start_inbound_supervisor

        start_inbound_supervisor()
    except Exception:  # noqa: BLE001
        pass
    try:
        yield
    finally:
        try:
            from luckycat.weixin_clawbot import stop_inbound_supervisor

            stop_inbound_supervisor()
        except Exception:  # noqa: BLE001
            pass
        tenant.set_strict(False)
```

扫码 `confirmed` 时写入凭据字段（值省略）并绑定索引：

`src/luckycat/weixin_clawbot.py`（956–997 行）

```python
    if st == "confirmed":
        bot_id = status.get("ilink_bot_id")
        bot_token = status.get("bot_token")
        user_id = status.get("ilink_user_id")
        base_url = status.get("baseurl") or DEFAULT_BASE_URL
        # ...
        save_credentials(
            {
                "bot_token": bot_token,
                "bot_id": bot_id,
                "user_id": user_id,
                "base_url": base_url,
                "context_token": None,
                "get_updates_buf": "",
                "session_expired": False,
                "session_expired_reason": None,
                "luckycat_username": owner,
            },
            owner=owner,
        )
        bind_weixin_to_owner(str(user_id or ""), owner)
        # ...
        wake_inbound_supervisor()
```

一对一绑定索引：

`src/luckycat/weixin_clawbot.py`（135–147 行）

```python
def bind_weixin_to_owner(weixin_user_id: str, owner: str) -> None:
    wid = (weixin_user_id or "").strip()
    if not wid:
        return
    owner_s = _safe_owner(owner)
    idx = _load_bind_index()
    # 同一微信只能绑一个招财猫账号：清掉旧映射
    for k, v in list(idx.items()):
        if k == wid or v == owner_s:
            if k != wid:
                idx.pop(k, None)
    idx[wid] = owner_s
    _save_bind_index(idx)
```

首条用户消息写入 `context_token`（推送门闩）：

`src/luckycat/weixin_clawbot.py`（1053–1077 行）

```python
def remember_context_token(
    user_id: str | None,
    context_token: str | None,
    *,
    owner: str | None = None,
) -> bool:
    """入站消息带来的 context_token，供后续回复/提醒复用。返回是否已写入。"""
    tok = (context_token or "").strip()
    if not tok:
        return False
    # ... load_credentials / owner 校验 ...
    creds["context_token"] = tok
    creds["session_expired"] = False
    creds["session_expired_reason"] = None
    save_credentials(creds, owner=own)
    return True
```

### 2.2 存储字段（凭据 / 绑定 / 公开状态）

路径常量：`CREDENTIALS_FILE = "weixin_clawbot.json"`、`USERS_DIR = "weixin_users"`、`BIND_INDEX_FILE = "weixin_bind_index.json"`（`weixin_clawbot.py:40-42`）。落盘根：`paths.scoped("INTERNAL", tenant.OWNER) / "notify"`。

| 文件 | 字段（名） | 用途 |
|------|------------|------|
| `weixin_users/<owner>/weixin_clawbot.json` | `bot_token` | iLink Bearer（不进 git；公开 API 只回 `token_hint`） |
| 同上 | `bot_id` / `user_id` | bot / 微信用户 id |
| 同上 | `base_url` | iLink API 根（默认 `https://ilinkai.weixin.qq.com`） |
| 同上 | `context_token` | 会话回发/推送门闩；扫码后为 `null`，用户发消息后写入 |
| 同上 | `get_updates_buf` | getupdates 游标（cursor） |
| 同上 | `session_expired` / `session_expired_reason` | 过期标记 |
| 同上 | `luckycat_username` / `updated_at` | 归属与时间戳 |
| `weixin_bind_index.json` | `{ weixin_user_id: owner }` | 入站路由 |

公开脱敏视图（设置页）：

`src/luckycat/weixin_clawbot.py`（321–346 行）

```python
def credentials_public(owner: str | None = None) -> dict[str, Any]:
    # ...
    return {
        "connected": connected,
        "bot_id": raw.get("bot_id") or None,
        "user_id_hint": _mask(...),
        "token_hint": _mask(token) if token else None,
        "has_context_token": has_ctx,
        "needs_relogin": needs_relogin,
        "need_user_message": bool(connected and not has_ctx),
        "ready_to_push": bool(connected and has_ctx),
        "inbound_running": inbound_supervisor_running(),
        # ...
    }
```

---

## 3. 入站消息时序

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontSize":"13px","actorBkg":"#eef2ff","actorBorder":"#c7d2fe","noteBkgColor":"#f8fafc"}}}%%
sequenceDiagram
  autonumber
  participant IL as iLink
  participant Sup as 入站监督器
  participant OwnLoop as owner 循环
  participant H as handle_inbound
  participant Med as weixin_media
  participant Img as image_session
  participant Adv as weixin_advisor
  participant Out as outer_agent
  participant Send as sendmessage

  Note over Sup: lifespan 启动 · 对账 connected owners
  OwnLoop->>IL: getupdates（约 35s）
  IL-->>OwnLoop: msgs + buf
  OwnLoop->>OwnLoop: persist_updates_buf
  OwnLoop->>H: USER 消息

  H->>H: lookup_owner_by_weixin
  alt 未绑定
    H->>Send: UNBOUND_TEXT
  else 已绑定
    opt 含图片
      H->>Med: download_and_decrypt
      Med-->>H: 明文字节
      H->>Img: put_image
    end
    H->>Send: PROCESSING_TEXT
    H->>H: rate_limit · advisor_lock
    Note over H: daemon _advise_and_reply
    H->>Adv: run_weixin_advisor
    Adv->>Out: interactive + history + pending
    Out-->>Adv: action / lookups
    Adv->>Adv: 快路径短答 · 落盘
    Adv-->>H: assistant_text
    H->>Send: chunked 700 字/片
    H->>Img: destroy_session
  end
```

**原理要点：**

- **监督器：** 每约 20s 或 wake 时对账；每 owner 一线程；断线指数退避至 60s；`LUCKYCAT_WEIXIN_INBOUND=0` 可关。
- **异步顾问：** 「处理中」先发；顾问在后台线程，避免卡死 getupdates。同 owner 非阻塞锁：忙则回「上一条还在处理」。
- **限频 / 截断：** 默认 6 次/分、入站 ≤800 字、出站 ≤1200 字、顾问分片 `_CHUNK=700`（环境变量可调入站/出站上限）。
- **无正文且无图：** 只记 `context_token`，不调顾问。

### 3.1 关键代码：supervisor / per-owner getupdates

`src/luckycat/weixin_clawbot.py`（1173–1191 行）

```python
def start_inbound_supervisor() -> None:
    """幂等启动监督器。由 API lifespan 调用。"""
    global _INBOUND_SUPERVISOR
    flag = (os.environ.get("LUCKYCAT_WEIXIN_INBOUND") or "1").strip().lower()
    if flag in ("0", "false", "no", "off"):
        return
    with _INBOUND_LOCK:
        if _INBOUND_SUPERVISOR is not None and _INBOUND_SUPERVISOR.is_alive():
            _INBOUND_WAKE.set()
            return
        _INBOUND_STOP.clear()
        _INBOUND_WAKE.set()
        t = threading.Thread(
            target=_supervisor_loop,
            name="luckycat-weixin-supervisor",
            daemon=True,
        )
        _INBOUND_SUPERVISOR = t
        t.start()
```

`src/luckycat/weixin_clawbot.py`（1217–1250 行）

```python
def _supervisor_loop() -> None:
    with tenant.use(tenant.OWNER):
        migrate_legacy_credentials()
    while not _INBOUND_STOP.is_set():
        try:
            with tenant.use(tenant.OWNER):
                _reconcile_owner_threads()
        except Exception:  # noqa: BLE001
            pass
        _INBOUND_WAKE.clear()
        _INBOUND_WAKE.wait(timeout=20.0)


def _reconcile_owner_threads() -> None:
    wanted = set(list_connected_owners())
    with _INBOUND_LOCK:
        current = set(_OWNER_THREADS.keys())
        # ... stop stale owners; start missing ...
        for owner in wanted - current:
            stop_ev = threading.Event()
            _OWNER_STOP[owner] = stop_ev
            t = threading.Thread(
                target=_owner_inbound_loop,
                args=(owner, stop_ev),
                name=f"luckycat-weixin-{owner[:20]}",
                daemon=True,
            )
            _OWNER_THREADS[owner] = t
            t.start()
```

单账号长轮询（`GETUPDATES_TIMEOUT_S = 35.0`，游标字段 `get_updates_buf`）：

`src/luckycat/weixin_clawbot.py`（481–500 行）

```python
def get_updates(
    *,
    token: str,
    base_url: str,
    get_updates_buf: str = "",
    timeout: float = GETUPDATES_TIMEOUT_S,
) -> dict[str, Any]:
    """POST ilink/bot/getupdates（入站长轮询）。"""
    try:
        return api_post(
            base_url,
            "ilink/bot/getupdates",
            {"get_updates_buf": get_updates_buf or "", "base_info": _base_info()},
            token=token,
            timeout=timeout,
        )
    except Exception as e:  # noqa: BLE001
        if "timed out" in str(e).lower() or "timeout" in str(e).lower():
            return {"ret": 0, "msgs": [], "get_updates_buf": get_updates_buf}
        raise
```

`src/luckycat/weixin_clawbot.py`（1267–1318 行）

```python
def _owner_inbound_loop(owner: str, stop_ev: threading.Event) -> None:
    """单账号 getupdates 循环；断线指数退避，过期标需重新扫码。"""
    tid = resolve_tenant_for_owner(owner)
    backoff = 1.0
    while not _INBOUND_STOP.is_set() and not stop_ev.is_set():
        with tenant.use(tid):
            creds = load_credentials(owner)
            token = str(creds.get("bot_token") or "").strip()
            # ...
            buf = str(creds.get("get_updates_buf") or "")
            try:
                resp = get_updates(
                    token=token,
                    base_url=base,
                    get_updates_buf=buf,
                    timeout=GETUPDATES_TIMEOUT_S,
                )
                # stale -> mark_session_expired; persist new buf; for msg in msgs: handle_inbound_message
                # ...
                backoff = 1.0
            except Exception as e:  # noqa: BLE001
                if _is_stale_error(e):
                    mark_session_expired(owner)
                    break
                stop_ev.wait(timeout=backoff)
                backoff = min(backoff * 2.0, INBOUND_BACKOFF_MAX_S)
```

### 3.2 关键代码：handle_inbound_message（路由 / 解密图 / 处理中 / daemon）

签名：`handle_inbound_message(msg: dict[str, Any], *, owner: str | None = None) -> dict[str, Any]`（`weixin_clawbot.py:579`）。

绑定解析 + 记 `context_token` + 入站图（最多 3 张）：

`src/luckycat/weixin_clawbot.py`（587–665 行）

```python
    from_user = str(msg.get("from_user_id") or msg.get("from_user") or "").strip()
    ctx = str(msg.get("context_token") or "").strip() or None
    text = _extract_inbound_text(msg)
    # lookup_owner_by_weixin -> target_owner；未绑定回 UNBOUND_TEXT
    # ...
    if ctx:
        remembered = remember_context_token(from_user or bound or None, ctx, owner=target_owner)

    image_session_id: str | None = None
    n_images = 0
    # ...
        img_items = extract_inbound_images(msg)
        if img_items:
            image_session_id = create_session(prefix=f"wx-{target_owner}")
            for img in img_items[:3]:
                raw = download_and_decrypt_image_item(img, cdn_base_url=cdn)
                put_image(image_session_id, data=raw, mime=sniff_mime(raw), name="weixin.png")
                n_images += 1
```

即时「处理中」后，顾问进 daemon 线程（不阻塞 getupdates）：

`src/luckycat/weixin_clawbot.py`（689–819 行）

```python
    # 即时「处理中」（必须在顾问之前发出，且不阻塞 getupdates）
    if ctx:
        send_text_message(
            text=PROCESSING_TEXT,
            to_user_id=to,
            token=token,
            base_url=base,
            context_token=ctx,
        )
    # check_rate_limit ...
    def _advise_and_reply() -> None:
        with tenant.use(tid):
            lock = owner_advisor_lock(target_owner)
            if not lock.acquire(blocking=False):
                # 回「上一条还在处理」并 destroy_session
                return
            try:
                adv = run_weixin_advisor(
                    owner=target_owner,
                    text=inbound_text,
                    image_session_id=sid,
                )
                reply = str(adv.get("assistant_text") or "").strip()
                if ctx and reply:
                    send_chunked_weixin_text(
                        text=reply,
                        to_user_id=to,
                        token=tok2,
                        base_url=base,
                        context_token=ctx2,
                    )
            finally:
                # destroy_session(sid); lock.release()
                pass

    threading.Thread(
        target=_advise_and_reply,
        name=f"weixin-adv-{target_owner[:16]}",
        daemon=True,
    ).start()
```

（上段为便于阅读的压缩引用；完整实现见 `weixin_clawbot.py:689-819`。）

---

## 4. 会话 history、pending、截图识图 / 持仓更新

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontSize":"14px","primaryColor":"#eef2ff","primaryBorderColor":"#c7d2fe","secondaryColor":"#f8fafc","tertiaryColor":"#ecfdf5"}}}%%
flowchart TB
  subgraph IN["① 入站素材"]
    direction LR
    T[文本 query]
    P[图片 item]
    P --> AES["weixin_media<br/>AES-128-ECB"]
    AES --> IS["image_session<br/>临时目录"]
  end

  subgraph AD["② weixin_advisor 装配"]
    direction TB
    CID["conversation_id<br/>wx-owner"]
    HIST["load_recent_history<br/>messages.ndjson"]
    PEND["get_pending_portfolio_update<br/>meta.json"]
    CID --> HIST
    CID --> PEND
  end

  subgraph OG["③ run_outer_agent"]
    direction TB
    AUTO["有图 → 自动 image_recognize"]
    TOOL["工具循环 ≤5 轮<br/>update · undo · recognize"]
    PACK["JSON：reply · handoff"]
    AUTO --> TOOL --> PACK
  end

  subgraph POST["④ 顾问后处理"]
    direction TB
    CONF["确认语 + pending 补刀 apply"]
    SYNC["写入成功清 pending<br/>否则从 lookups 刷新"]
    FAST["_weixin_fast_answer"]
    SAVE["persist_turn → ndjson"]
    CONF --> SYNC --> FAST --> SAVE
  end

  T --> AD
  IS --> AD
  HIST --> OG
  PEND --> OG
  IS --> AUTO
  PACK --> POST

  classDef step fill:#eef2ff,stroke:#c7d2fe,color:#0f172a
  class CID,HIST,PEND,AUTO,TOOL step
```

### 4.1 AES 图片解密（关键代码）

`weixin_media.download_and_decrypt_image_item`：

1. URL = `media.full_url` 或 `CDN/download?encrypted_query_param=…`
2. 拉密文（上限 12MB；忽略进程代理，与 iLink 一致）
3. 有 `aeskey`/`aes_key` → AES-128-ECB + PKCS7 去垫；无密钥则当明文
4. `sniff_mime` 后写入 `image_session`（单消息最多 3 张）

`src/luckycat/weixin_media.py`（58–89 行）

```python
def decrypt_aes_ecb(ciphertext: bytes, key: bytes) -> bytes:
    if len(key) != 16:
        raise ValueError("AES key 须 16 字节")
    cipher = Cipher(algorithms.AES(key), modes.ECB())
    decryptor = cipher.decryptor()
    padded = decryptor.update(ciphertext) + decryptor.finalize()
    unpadder = PKCS7(128).unpadder()
    return unpadder.update(padded) + unpadder.finalize()


def download_and_decrypt_image_item(
    image_item: dict[str, Any],
    *,
    cdn_base_url: str = DEFAULT_CDN_BASE,
) -> bytes:
    # ... resolve full_url or encrypt_query_param ...
    blob = _fetch_bytes(url)
    aeskey = str(image_item.get("aeskey") or "").strip() or None
    aes_b64 = str(media.get("aes_key") or "").strip() or None
    if not aeskey and not aes_b64:
        return blob  # 明文 CDN
    key = parse_aes_key(aeskey_hex=aeskey, aes_key_b64=aes_b64)
    return decrypt_aes_ecb(blob, key)
```

密钥材料只来自消息字段名 `aeskey` / `aes_key`（文档不展示任何真值）；解析见 `parse_aes_key`（`weixin_media.py:41-55`）。

### 4.2 history / `pending_portfolio_update`（关键代码）

会话目录：`INTERNAL/conversations/wx-<owner>/`  
- `messages.ndjson`：逐行 `{ts, role, content, ...}`  
- `meta.json`：含可选 `pending_portfolio_update`

`src/luckycat/weixin_advisor.py`（221–272 行）

```python
def load_recent_history(conversation_id: str, *, max_turns: int | None = None) -> list[dict[str, str]]:
    """读取同一微信会话近 N 轮 user/assistant（稳定 conversation_id=wx-<owner>）。"""
    n = max_turns if max_turns is not None else history_turn_limit()
    path = paths.INTERNAL / "conversations" / conversation_id / "messages.ndjson"
    # ... 解析 role in {user,assistant} ...
    return rows[-(max(1, n) * 2) :]


def get_pending_portfolio_update(conversation_id: str) -> dict[str, Any] | None:
    meta = _read_conv_meta(conversation_id)
    pending = meta.get("pending_portfolio_update")
    if not isinstance(pending, dict):
        return None
    positions = pending.get("positions")
    if not isinstance(positions, list) or not positions:
        return None
    return pending


def set_pending_portfolio_update(conversation_id: str, pending: dict[str, Any] | None) -> None:
    # pending is None -> pop key; else patch meta.json
    ...
```

`pending_portfolio_update` 典型字段（结构，非样例持仓）：`action`、`positions`、`cash_cny`、`reason`、`source`（`update_portfolio_preview` | `image_recognize`）、`saved_at`。

来源与确认补刀：

- 优先：工具 `update_portfolio` 且 `needs_confirmation` 的 preview（`_extract_pending_from_outer`）
- 其次：`image_recognize.structured.positions`
- 用户短确认 → 外层应 `confirmed=true`；漏写时 `_apply_pending_update` 补刀（`weixin_advisor.py:772-812`）
- 写入成功 → `clear_pending_portfolio_update`

### 4.3 关键代码：`run_weixin_advisor` → `run_outer_agent` → 分片回发

`src/luckycat/weixin_advisor.py`（690–752 行）

```python
def run_weixin_advisor(
    *,
    owner: str,
    text: str,
    image_session_id: str | None = None,
) -> dict[str, Any]:
    """微信顾问：稳定会话 + 近 N 轮历史 + 外层工具（识图/持仓）+ 快路径。"""
    tid = resolve_tenant_for_owner(owner)
    with tenant.use(tid):
        return _run_weixin_advisor_body(
            owner=owner,
            text=text,
            image_session_id=image_session_id,
        )


def _run_weixin_advisor_body(...):
    cid = weixin_conversation_id(owner)
    history = load_recent_history(cid)
    pending = get_pending_portfolio_update(cid)
    outer = run_outer_agent(
        query,
        profile="interactive",
        owner=owner,
        image_session_id=image_session_id,
        history=history,
        pending_update=pending,
    )
```

外层签名与自动识图：

`src/luckycat/outer_agent.py`（212–274 行）

```python
def run_outer_agent(
    query: str,
    *,
    profile: str = "interactive",
    should_cancel: Callable[[], bool] | None = None,
    complete: CompleteFn | None = None,
    owner: str | None = None,
    image_session_id: str | None = None,
    history: list[dict[str, Any]] | None = None,
    pending_update: dict[str, Any] | None = None,
) -> dict[str, Any]:
    # ...
    has_images = bool(ctx["image_session_id"])
    # 有图：先自动 image_recognize 一轮
    if has_images:
        auto_vision = execute_tool("image_recognize", {"focus": ""}, context=ctx)
        packet["lookups"].append(
            {"tool": "image_recognize", "arguments": {"focus": "", "auto": True}, "result": auto_vision}
        )
```

分片回发（`_CHUNK = 700`）：

`src/luckycat/weixin_advisor.py`（879–900 行）

```python
def send_chunked_weixin_text(
    *,
    text: str,
    to_user_id: str,
    token: str,
    base_url: str,
    context_token: str | None,
) -> list[dict[str, Any]]:
    from .weixin_clawbot import send_text_message

    results: list[dict[str, Any]] = []
    for part in _chunk_text(text, size=_CHUNK):
        results.append(
            send_text_message(
                text=part,
                to_user_id=to,
                token=token,
                base_url=base_url,
                context_token=context_token,
            )
        )
    return results
```

### 4.4 与网页顾问共用的 agent 栈

| 层 | 微信 | 网页 `chat_runner` |
|----|------|-------------------|
| 外层 | `run_outer_agent(..., history, pending_update, image_session_id)` | 同函数；当前主路径传 `owner` + `image_session_id`（会话图同样临时） |
| 工具 | `agent_tools` + `portfolio_tools` | 相同 |
| 下游 | **不跑**完整 `run_portfolio` LangGraph；handoff 后用 flash/持仓快照短答 | handoff 可进入完整复盘流水线、流式步骤、信号卡 |
| 免责 | 微信正文剥掉 `DISCLAIMER` | 信号卡/看板仍带声明 |
| 会话 id | 稳定 `wx-<owner>` | 用户创建的 conversation |

要点：微信是「同一 outer + 同一持仓工具」的薄通道；差异在 **通道策略**（快路径、history/pending 注入、分片回发），不是另一套业务模型。

---

## 5. 出站推送与定时路径

```mermaid
%%{init: {"theme":"base","themeVariables":{"fontSize":"14px","primaryColor":"#eef2ff","primaryBorderColor":"#c7d2fe","secondaryColor":"#f8fafc","tertiaryColor":"#ecfdf5"}}}%%
flowchart TB
  subgraph TRG["触发源"]
    direction LR
    D["daily_job<br/>收盘复盘"]
    W["intraday_watch<br/>盘中规则"]
    T["/api/notify/test"]
    R["入站顾问回复"]
  end

  subgraph DD["同日去重"]
    DED[("wechat_push_dedupe<br/>as_of:code:action")]
  end

  subgraph GATE["出站门闩（告警）"]
    direction LR
    C["bot_token + user_id"]
    X["context_token"]
    G["非 guest"]
  end

  subgraph SND["发送链"]
    direction TB
    NC["notify.WeChatChannel<br/>provider=openclaw-weixin"]
    ALT["send_alert_text<br/>单条 ≤3500"]
    CHK["send_chunked_weixin_text<br/>700 字/片"]
    SM["send_text_message → iLink"]
  end

  D --> DED --> NC
  W --> DED
  W --> NC
  T --> NC
  R --> CHK
  NC --> C
  NC --> X
  NC --> G
  NC --> ALT --> SM
  CHK --> SM

  classDef warn fill:#fffbeb,stroke:#fcd34d,color:#92400e
  class DED warn
```

### 5.1 关键代码：告警出站 `send_alert_text` / `WeChatChannel`

`src/luckycat/weixin_clawbot.py`（1080–1124 行）

```python
def send_alert_text(
    text: str,
    *,
    title: str | None = None,
    owner: str | None = None,
) -> dict[str, Any]:
    """用已保存凭据发送文本提醒（NotifyChannel 用）。缺 context_token 时不假装成功。"""
    # load bot_token / user_id / context_token from credentials file
    if not token or not to:
        return {"ok": False, "skipped": True, "reason": ..., "need_relogin": ...}
    if not ctx:
        return {
            "ok": False,
            "skipped": True,
            "reason": NEED_USER_MESSAGE_REASON,
            "need_user_message": True,
            "channel": "wechat",
            "provider": "openclaw-weixin",
        }
    body = f"{title}\n\n{text}" if title else text
    resp = send_text_message(
        text=body[:3500],
        to_user_id=to,
        token=token,
        base_url=base,
        context_token=ctx,
    )
```

`src/luckycat/notify.py`（187–207 行）

```python
def _send_openclaw_weixin(
    text: str,
    *,
    title: str | None,
    token: str = "",
    to: str = "",
) -> dict[str, Any]:
    """经微信 ClawBot iLink 协议直发（不依赖 OpenClaw Gateway）。"""
    if notify_blocked_for_guest():
        return {"ok": False, "skipped": True, "reason": "游客不推送", ...}
    from .weixin_clawbot import send_alert_text

    # token/to 参数保留兼容；实际以租户凭据文件为准（扫码登录写入）
    _ = (token, to)
    return send_alert_text(text, title=title)
```

底层协议发送（顾问分片与告警共用）：

`src/luckycat/weixin_clawbot.py`（454–478 行）

```python
def send_text_message(
    *,
    text: str,
    to_user_id: str,
    token: str,
    base_url: str,
    context_token: str | None = None,
) -> dict[str, Any]:
    """POST ilink/bot/sendmessage。"""
    # msg.message_type=BOT; item_list TEXT; optional context_token
    resp = api_post(base_url, "ilink/bot/sendmessage", body, token=token, timeout=API_TIMEOUT_S)
    # ...
```

### 5.2 日更路径（关键代码）

- 入口：`python -m luckycat run-daily` ← `scripts/run-daily.sh` ← `luckycat-daily.timer`
- `run_daily` → `run_portfolio` → 纸面台账 + alerts → `push_sell_upgrades`
- 只推 **持仓上新的卖出/减仓，或减仓→卖出升级**；同日 `dedupe_key`（形如 `as_of:code:action`）去重，文件 `INTERNAL/alerts/wechat_push_dedupe.json`
- `run_daily_all`：站长 + 其他有持仓/关注的租户各跑一遍（多用户已合入）

`src/luckycat/daily_job.py`（32–64 行）

```python
def run_daily(
    *,
    mode: str = "dry_run",
    as_of: str | None = None,
    liquidity_gate: str | None = None,
    force: bool = False,
    notify: bool = True,
    notify_even_if_unchanged: bool = False,
) -> dict[str, Any]:
    # 非交易日且非 force -> skipped
    result = run_portfolio(
        query="每日持仓复盘（cron）",
        mode=mode,
        as_of=day,
        liquidity_gate=liquidity_gate,
    )
    artifacts = post_portfolio_artifacts(result)
    if notify:
        # 微信：仅卖出/减仓新出现或升级（内含同日去重）
        wechat_out = push_sell_upgrades(result)
```

`src/luckycat/notify.py`（434–477 行）

```python
def push_sell_upgrades(
    result: dict[str, Any],
    *,
    force: bool = False,
) -> dict[str, Any]:
    """日更后：对卖出/减仓升级推微信；飞书若已配置则发摘要（并存，去留待产品拍板）。"""
    events = sell_upgrade_events(as_of, signals, portfolio_codes=codes)
    dedupe = load_dedupe()
    wechat = WeChatChannel()
    for ev in events:
        key = ev["dedupe_key"]
        if not force and key in dedupe:
            skipped.append({"dedupe_key": key, "reason": "同日已推送"})
            continue
        title, text = format_sell_push_message(ev, as_of=as_of)
        w = wechat.send_text(text, title=title)
        if w.get("ok"):
            dedupe.add(key)
    save_dedupe(dedupe)
    return {"as_of": as_of, "events": len(events), "sent": sent, "skipped": skipped, ...}
```

### 5.3 盯盘路径（关键代码）

- 入口：`python -m luckycat watch-loop` ← `luckycat-watch.service`
- 时段 9:30–11:30 / 13:00–15:00；规则触发 → 卖出侧可 LLM 复判 → `_push` → 同一 `WeChatChannel` + 同一 dedupe 文件
- 盘中不推买入；不下单；推送文案带免责（与微信 **对话** 不附免责区分）

`src/luckycat/intraday_watch.py`（674–686 行）

```python
def _push(item: dict[str, Any], *, notify: bool) -> dict[str, Any]:
    key = item["dedupe_key"]
    if not notify:
        return {"ok": False, "skipped": True, "reason": "已禁用通知"}
    dedupe = load_dedupe()
    if key in dedupe:
        return {"ok": False, "skipped": True, "reason": "同日已推送"}
    title, text = format_intraday_push_message(item)
    result = WeChatChannel().send_text(text, title=title)
    if result.get("ok"):
        dedupe.add(key)
        save_dedupe(dedupe)
    return _safe_push_result(result)
```

### 5.4 顾问出站 vs 告警出站

| | 顾问对话 | 日更/盯盘告警 |
|--|----------|---------------|
| 入口 | `send_chunked_weixin_text` | `WeChatChannel.send_text` → `send_alert_text` |
| 分片 | `_CHUNK=700` | 单条 `body[:3500]` |
| 门闩 | 入站即时 `context_token` | 凭据里已记住的 `context_token`；缺则 `need_user_message` |
| 游客 | 绑定阶段已拒 | `notify_blocked_for_guest` |

---

## 6. 数据流总览（文字）

1. **绑定：** Web 登录 → 扫码 API → 凭据落盘 → bind index → 监督器起线程  
2. **握手：** 用户先发消息 → 存 `context_token`  
3. **问答：** getupdates → 绑账号 →（解密图）→ 处理中 → outer+快路径 → 分片回发 → 落盘 history/pending  
4. **改仓：** 识图/工具出 preview → pending → 用户确认 → `update_portfolio(confirmed=true)` → 清 pending；可 `undo_portfolio`  
5. **推送：** 日更/盯盘算事件 → dedupe → `send_alert_text` → iLink  

---

## 7. 合入状态与「未合入」

**已在 main（本架构默认包含）：**

- PR #10 `openclaw-weixin-notify`：自研 ClawBot 通道  
- PR #11 `weixin-reply-latency`：异步顾问、快路径、去免责等  
- PR #12 `portfolio-screenshot-import`：识图/持仓工具  
- PR #9 邮件多用户 + 微信入站租户上下文  
- 日更 `daily_job` + 盯盘 `intraday_watch` 微信推送路径  

**未合入 main（勿当成线上已有）：**

- 分支 `cursor/user-scheduled-tasks-f5f5`：用户可配置定时任务 UI/API、盘前复盘能力注册表挂接等（相对 main 仍有独立提交）  
- 分支 `cursor/intraday-watch-853e` 顶端相对 main 的额外提交（安装脚本/状态展示等增量）；**盯盘主循环与微信推送本身已在 main**  
- 任何仍依赖 OpenClaw Gateway hook 的旧路径：当前代码已直连 iLink，Gateway 不在主路径  

---

## 8. Mermaid 图清单

| # | 图 | 本节 |
|---|----|------|
| 1 | 总体架构组件图（分层 flowchart） | §1 |
| 2 | 扫码绑定时序 | §2 |
| 3 | 入站消息时序 | §3 |
| 4 | 识图 / pending / outer 数据流 | §4 |
| 5 | 出站推送与日更/盯盘 | §5 |

### 8.1 本次代码小节索引

| 小节 | 内容 |
|------|------|
| §2.1 | lifespan 启停监督器；扫码 confirmed 落盘；`bind_weixin_to_owner`；`remember_context_token` |
| §2.2 | 凭据 / bind index / `credentials_public` 字段表 |
| §3.1 | `start_inbound_supervisor` / `_supervisor_loop` / `_reconcile_owner_threads` / `get_updates` / `_owner_inbound_loop` |
| §3.2 | `handle_inbound_message` 路由、解密图、PROCESSING_TEXT、daemon `_advise_and_reply` |
| §4.1 | `decrypt_aes_ecb` / `download_and_decrypt_image_item` |
| §4.2 | `load_recent_history` / pending meta API |
| §4.3 | `run_weixin_advisor` → `run_outer_agent` → `send_chunked_weixin_text` |
| §5.1 | `send_alert_text` / `_send_openclaw_weixin` / `send_text_message` |
| §5.2 | `run_daily` / `push_sell_upgrades` |
| §5.3 | 盯盘 `_push` |
| §5.4 | 顾问分片 vs 告警截断对照表 |

**渲染校验：** 五图均经 `@mermaid-js/mermaid-cli` 12.2.0（`mmdc`）导出 SVG 成功；配色与站点 CSS 变量对齐（`theme: base`）。图中禁止 `~`（易触发 sequence 解析错误）；sequence 参与者勿用 `Loop` 作别名（与 `loop` 关键字冲突）。分片常量对照 main：`weixin_advisor._CHUNK = 700`，`GETUPDATES_TIMEOUT_S = 35.0`，告警截断 `[:3500]`。
