---
title: 多 Agent 协作完全指南：分工、通信、上下文
date: 2026-12-10
excerpt: 把多 Agent 调研、六种协作模型、通信机制与上下文管理收成一条主线：单一 Agent 会被上下文窗口困住，多 Agent 是把膨胀搬到你能管理的地方。
category: Agent 开发
series: Agent 实战
seriesOrder: 20
ogImage: /images/multi-agent-collaboration/fig2-six-models.png
lang: zh
draft: false
---

> **这篇文章把之前关于多 Agent 的所有内容融成一条线**：调研（12 框架源码）、教学（6 协作模型）、通信机制（邮箱/订阅/移交）、上下文管理——不再分块罗列，而是顺着一条主线讲下去。
>
> **主线**：所有多 Agent 方案，本质上都在解决同一个问题——**单一 Agent 会被它的上下文窗口困住**。而每种多 Agent 方案，又各自用不同的结构引入了新的「上下文膨胀点」。理解多 Agent，就是理解这两种上下文力量的对抗。
>
> 文中的架构图由 HTML 绘制并导出成图片，在任何 Markdown 环境（GitHub / VS Code / Obsidian / 语雀）都能直接显示。

---

## 一、单一 Agent 的困境：被自己的上下文窗口困住

先从一个最小的事实出发：**一个 LLM Agent，本事越大，它的上下文窗口就越不够用。**

**图：单一 Agent 的上下文窗口结构与双向演化**

![单一 Agent 的上下文窗口结构与双向演化](/images/multi-agent-collaboration/fig11-context-window.png)


**图：单一 Agent 的三种失败模式**

![单一 Agent 的三种失败模式](/images/multi-agent-collaboration/fig1-single-agent.png)


这三个失败模式，是**同根**的：上下文越滚越长（①），逼迫 Agent 把多种角色塞进一个窗口（②），窗口被塞满后注意力被稀释、开始跑偏（③）。

**多 Agent 协作的出发点，就是把「一个大脑」拆掉**：用多个独立的上下文窗口，各自扮演专业角色，并行或接力地分担任务。这样每个 Agent 的窗口都小、都专、都不容易跑偏。

但——**拆是有代价的**。拆出来的「多个 Agent 之间怎么打交道」，又会长出新的上下文问题。这就是贯穿全篇的主线。

**最小示例**：单 Agent 就是「不断往上下文窗口塞消息」，窗口有限、越装越多，最终必然撞上限：

```ts
// 单 Agent = messages 数组越滚越长，窗口有上限 → 必撞墙
type Msg = { role: 'user' | 'assistant'; content: string };

async function singleAgent(prompt: string, history: Msg[], call: any) {
  const all = [...history, { role: 'user', content: prompt }];
  const reply = (await call(all)).text;          // 把整段历史交给 LLM
  return [...all, { role: 'assistant', content: reply }]; // 下一轮更长
}
// 问题：历史(含 system + 每轮对话 + 工具结果) 只增不减，
//       离窗口上限越近，①膨胀②角色单一③跑偏 越明显 → 这就是「为什么要拆」
```

---

## 二、总纲领：六种协作模型，都是「怎么分工」的一种答案

拆掉一个大脑之后，第一个要回答的问题是：**多个 Agent 之间，谁来指挥、怎么分工、怎么把结果拼回去？** 业界沉淀出六种经典模型。

**图：六种多 Agent 协作模型总览**

![六种多 Agent 协作模型总览](/images/multi-agent-collaboration/fig2-six-models.png)


这六种模型**不是并列的六个孤立方案**，它们分别在回答「分工」的不同侧脸：

| 模型 | 有没有主管 | 并行性 | 一句话 |
|---|---|---|---|
| **M1 Supervisor** | 有（主管常驻） | 可并行派发 | 大脑 + 手脚 |
| **M2 Handoff** | 无（话筒流） | 无 | 交棒接力 |
| **M3 Pipeline** | 无（工序定序） | 无 | 组装线 |
| **M4 Parallel-DAG** | 视实现 | 强 | 分叉再汇合 |
| **M5 GroupChat** | 无（圆桌） | 无（轮流） | 多人讨论 |
| **M6 Blackboard** | 无（对等） | 有（并发读写） | 公告栏 |

接下来顺着主线，逐个模型讲清楚它的「协作机制 + 通信 + 上下文解法 + 源码」，你会看到每种模型都同时在做一个动作：**一边靠结构（隔离窗口/分工）对抗单一 Agent 的上下文膨胀，一边又各自发明了新的上下文管理手段来对抗自己引入的新膨胀点。**

**最小示例**：这六种模型，抽象成 TS 就是「六种不同的『协调函数』」——入参是参与者，出参是「下一轮该做什么」，差异只在谁能见谁、谁说话：

```ts
// 六种协作模型 = 六种「协调函数」：决定「谁能见谁 / 谁下一步 / 谁合并」
type AgentLike = { name: string; inbox?: string[] };
type Coordination = (participants: AgentLike[], state: unknown) => unknown;

// 每种模型的主责不同——但「协调」这个抽象一致：
const supervisor:   Coordination = (ps) => ps;        // 主管看/Router 决定派谁
const handoff:      Coordination = (ps) => ps[0];     // 话筒交给下一位
const pipeline:     Coordination = (ps) => ps.map(p => p.name + '→'); // 工序串
const parallelDag:  Coordination = (ps) => ps;        // 并行 fan-out + 汇聚
const groupChat:    Coordination = (ps) => ps;        // 谁在桌面听/说
const blackboard:   Coordination = (ps) => ps;        // 谁订阅了这笔消息
// （这里 body 是示意；真实里 coordinator 会把「谁能见、谁说话、谁合并」写清楚）
```

> 记住这条主线：**六种模型的差别，本质是「谁指挥、谁能看到谁、谁合并结果」三种选择**——后面每一章都在这三个维度上展开。

---

## 三、M1 · Supervisor：用「隔离窗口」对抗膨胀，却撞上「汇总带宽」

### 3.1 协作机制

Supervisor 是**最常用**的模型，因为直觉最好懂：一个主管，负责拆任务、派活、汇总；多个子 Agent 各自独立干活。子 Agent **互相不见面**，信息流全是「主管 → 子 → 主管」。

商业实现里，子 Agent 的调用被**封装成主管的工具调用**——这非常优雅：主管的 Agent Loop 对「调子 Agent」和「调一个查时间的工具」没有区别。

```ts
// OpenAI Agent SDK：Agent.as_tool() —— 主管保持活跃，只拿回子 Agent final_output
const research = new Agent({ ... });
const supervisor = new Agent({
  tools: [research.as_tool()],   // 子 Agent 变成工具
  ...
});
```

源码佐证（见调研）：
- **CrewAI**：`Crew._create_manager_agent()` + `DelegateWorkTool`/`AskQuestionTool`，hierarchical 模式主管把活委派给角色子 Agent。
- **DeerFlow**：lead 经 `task` tool spawn `SubagentExecutor`，子 Agent 跑在隔离事件循环。
- **你的项目**：`src/agent/orchestrator.ts` 的 Planner → Dispatcher → Aggregator，正是 M1。

**图：M1 · Supervisor 主管拆派、隔离子窗口与汇总**

![M1 · Supervisor 主管拆派、隔离子窗口与汇总](/images/multi-agent-collaboration/fig3-supervisor.png)


### 3.2 它的上下文逻辑

M1 的上下文是「**两头堵**」：

- **好的一面**：每个子 Agent 是**独立上下文窗口**，天然阻断「单一 Agent 的历史共享膨胀」——N 个子 Agent 不会各自复制主管的历史。
- **坏的一面**：主管要汇总 N 个子结果，**主管的上下文随子 Agent 数量线性膨胀**。

**M1 的三招解法**：
1. **隔离子窗口**：子 Agent 只拿到「任务所需参数」，不背主管全对话（`as_tool` 天然如此）。
2. **只收最终产出**：主管收 `final_output`，丢子 Agent 的完整过程。
3. **汇总前压缩**：子结果太多时先摘要，再让主管综合。

> 结论：**M1 用「隔离」防了单一 Agent 的膨胀，代价是把膨胀转移到主管的汇总上**。子 Agent 越多，主管越胖。

---

## 四、M2 · Handoff 移交：用「交棒」控制上下文边界

### 4.1 协作机制

Handoff 是**话筒交接**：当前 Agent 决定把整段对话交给下一个，一次只有一个活跃。没有主管、没有汇总——纯粹是「让下一位继续」。

```
用户 → [Triage] → behind → [Sales] → behind → [Refund] → transfer_back → [Triage]
```

源码佐证：
- **OpenAI Swarm**：`transfer_to_*` 函数返回 Agent，`Swarm.run()` 换 `active_agent` —— **同步 while-loop**，根本没用到邮箱。
- **OpenAI Agent SDK**：`Handoff` + `NextStepHandoff`，LLM 调 `transfer_to_<agent>` 工具切换活跃者。

一个关键理解（之前专门澄清过）：**在 Handoff 系框架里，「下一个 Agent」本质上主要是「另一段 system prompt + 工具集合」**。它不继承旧 Agent 的内部状态，只共享会被重整的对话历史。

```python
# Swarm: class Agent（真正只有身份 + 工具箱）
Agent(name, model, instructions, functions, ...)
```

**图：M2 · Handoff 移交与上下文边界重整**

![M2 · Handoff 移交与上下文边界重整](/images/multi-agent-collaboration/fig4-handoff.png)


### 4.2 它的上下文逻辑

M2 的膨胀风险在**移交那一下**：如果无脑把整段历史传给下一个 Agent，链越长、末端越胖。

**OpenAI Agent SDK 的解法（源码）**：
- `Handoff` 带 **`input_filter`**：决定哪些消息能传下去。
- **`nest_handoff_history`**：把前 Agent 的历史打包/压缩成一段摘要（`<CONVERSATION HISTORY>` 标记），而不是原样展开。
- **`Session` + compaction**：跨移交持久化 + 超限自动压缩（`OpenAIResponsesCompactionAwareSession`）。

> 结论：**M2 靠「把移交当整理上下文的机会」控膨胀**——每次交棒都 filter + 压缩。诚实的边界：`nest_handoff_history` 是 beta，且不是脱敏机制，可能把工具参数带进摘要。

---

## 五、M3 · Pipeline 流水线：用「有效产物」切断无关过程

### 5.1 协作机制

流水线是最朴素也最好懂：任务按**固定的 SOP** 在角色间传递，上一步的产物是下一步的输入。磨最典型的例子是 MetaGPT 的「软件公司」：PM → Architect → Developer → QA。

```python
# MetaGPT：角色的「观察链」就是工序 —— 每个 Role watch 前驱 Action
class ProductManager(Role): ...
class Architect(Role):
    # 只有当「需求文档」出现时，架构师才动（cause_by 匹配）
    pass
# 核心哲学：Code = SOP(Team)
```

关键：**没有主管在中间指挥**——「谁做下一步」由工序本身决定（`Role._watch([ActionType])` 按 `Message.cause_by` 订阅前驱产物）。

**图：M3 · Pipeline 流水线架构（工序链 → 产物即边界）**

![M3 · Pipeline 流水线架构](/images/multi-agent-collaboration/fig7-pipeline.png)

### 5.2 它的上下文逻辑

M3 的膨胀风险是**链尾累积**：如果每一环都拿到前面所有环节的完整过程，末端 Agent 的上下文 ≈ 整条链的历史。

**解法**：**每环只传「产物」（deliverable），不传「过程」**——下游看到的是上一环的方案/代码/报告，而不是上一环的思考过程。必要时用摘要把早期历史压成一段上下文焦点。

> 结论：**M3 靠「产物即边界」**——把过程留在本地，产物传给下一环，阻断链式累积。

---

## 六、M4 · Parallel-DAG 并行图：最「多 Agent 特有」的上下文合并难题

### 6.1 协作机制

并行图真正能**提升吞吐**：无依赖的分支并发跑，依赖到齐才进下一节点，最后汇聚。它是 LangGraph 的重头。

**图：M4 · Parallel-DAG 并行图架构（并行改动共享状态 → reducer + checkpointer）**

![M4 · Parallel-DAG 并行图架构](/images/multi-agent-collaboration/fig8-parallel-dag.png)

### 6.2 它的上下文难题（和前面都不一样）

M4 的膨胀不是「历史变长」，而是**多个 Agent 并发改写同一份共享 State**。这是前面所有模型都没有的挑战：

```
并行分支 A: findings += [A的结果]
并行分支 B: findings += [B的结果]
并行分支 C: findings += [C的结果]

// 没有 reducer 时（默认"整字段替换"）：
// 三个分支读到旧 findings，各自写回 → 后写覆盖先写 → 丢数据！
```

**LangGraph 的双保险**：
- **Reducer（合并规则）**：把「赋值」改成「合并」。`findings = merge(旧, 新)`，并行的多次更新**合并不是替换**，避免丢数据。
- **Checkpointer（断点存档）**：每步存一份，某分支失败从 checkpoint 续跑，**不重跑已完成分支、不重复扣费**。

> 结论：**M4 的上下文管理 = reducer 把「并发写」变安全 + checkpointer 让「共享上下文」可续跑**。这是整篇里最值得抄的东西（呼应你主总览那句判断）。

---

## 七、M5 · GroupChat 群聊：共享历史「人人同增」的圆桌

### 7.1 协作机制

群聊是最「像人吵架」的模型：多个 Agent 围着一张共享桌子（一段 `ChatHistory`），轮流往桌上放自己的话、读别人的话。两条策略约束：

- **选人策略 Selection Strategy**：每轮谁发言（round-robin，或 LLM 挑）。
- **终止策略 Termination Strategy**：什么时候这场讨论该停。

```python
# Semantic Kernel：AgentGroupChat
while not complete:
    selected = selection_strategy.next(agents, history)     # 谁说话
    is_complete = termination_strategy.should_terminate(...) # 何时停
```

**图：M5 · GroupChat 群聊架构（共享桌面 + 选人/终止策略）**

![M5 · GroupChat 群聊架构](/images/multi-agent-collaboration/fig9-groupchat.png)

### 7.2 它的上下文逻辑

M5 的膨胀最痛：**所有成员共享同一段历史，人人背着同一份增长**。而且一次一个发言（单活跃锁），不能并行。

**三招解法**：
1. **终止策略控时长**（`max_turns`/`TerminationCondition`）——给「停不下来」上个闸门。
2. **选人策略控质量**（LLM 挑最有价值的下一人）——避免无关者灌水（代价：每轮多一次模型调用）。
3. **reducer 收尾压缩**（SK `reduce_history`/`ChatHistoryReducer`）——超标时压成摘要。

> 结论：**M5 用「约束发言节奏与终止」对抗共享历史膨胀**。它和 M6 的区别：M5 是「共享同一张桌、轮流说」，M6 是「共享一块板、各写各看」。

---

## 八、M6 · Blackboard 黑板：把「可见」做成可裁剪的

### 8.1 协作机制

黑板是对等模型：多个 Agent 读写一块共享状态/消息总线，彼此松散协作、不点名。它与邮箱（通信层）的关系很近，但本质是「共享状态 + 各取所需」。

```
          ▦ 共享黑板 / Environment / Message Bus
  Agent A ⇄ 订阅命中才进记忆  Agent B  ⇄ ...  Agent C
```

**核心**：不是所有 Agent 都看全部，而是通过**订阅过滤 / 可见性规则**让每个 Agent **各取所需**。这才是它防膨胀的关键。

**图：M6 · Blackboard 黑板架构（共享黑板 + 订阅过滤各取所需）**

![M6 · Blackboard 黑板架构](/images/multi-agent-collaboration/fig10-blackboard.png)

### 8.2 它的上下文逻辑

M6 的膨胀风险是 **共享状态 ×N**：如果无脑全广播，每个 Agent 都背一份完整共享历史 → N 份膨胀。

**解法（把「可见」分级、可裁剪）**：
- **MetaGPT**：私有 `msg_buffer` + `Role._watch` 订阅过滤 → 只膨胀自己关心的部分。
- **AgentVerse**：`update_visible_agents` + 切小组（`ClassroomVisibility`）+ 定向投递 `get_valid_receiver`。

> 结论：**M6 靠「写入时选人」控上下文**——把「共享」变成「共享但各取所需」。这也是「邮箱式异步通信」最贴的模型。

---

## 九、统一视角：通信机制 & 上下文膨胀谱

### 9.1 通信机制：三种「消息怎么传」，及各怎么选

协作模型回答「谁分工」，**通信机制回答「消息怎么传」**——两者**正交**。理解多 Agent 通信，不是背三种机制的名字，而是搞清每个机制的**传输形态、同步/异步、持久性、适用范围**，以及和协作模型的组合方式。

#### 9.1.1 三种机制，逐个讲透

**① 同步函数调用（嵌套 / 工具调用）**

- **形态**：A 调用 B，B 跑完返回结果，A 继续。**阻塞、原子、栈上完成**。
- **实现**：OpenAI Agent SDK `Agent.as_tool()` → `Runner.run(nested)` 返回 `final_output`；CrewAI `Task.execute_sync()` → `Agent.execute_task`。
- **为什么用**：简单、确定性、无漂移；主管（M1）天然适合——它要保持活跃、收集子结果。
- **局限**：调用方（主管）**阻塞等待**，无法线性扩展；不适合大量子 Agent 或长耗时子任务。
- **上下文视角**：子 Agent 拿不到主管全量对话（as_tool 只传参数）→ **天然隔离**。

**② 邮箱 / 异步投递（message mailbox）**

- **形态**：A 往 B 的 inbox 投消息后**立即返回**，B 空闲了再处理。**解耦、可缓冲**。
- **实现**：Claude Agent Teams 的 JSON 文件邮箱（`writeToMailbox` + 锁 + 写成功才算发）;MetaGPT 每 Role 的 `msg_buffer` / `MessageQueue`;CAMEL Workforce 的 `TaskChannel`。
- **为什么用**：主管/生产者不需阻塞；可**落盘持久化**、断点续跑、事后审计；天然支持**水平扩展**（多 worker 抢收件箱）。
- **局限**：多一层 broker/存储，投递语义要自己管理（发送成功=落地与否）、有背压/容错成本。
- **上下文视角**：每个 Agent 只看到**投给它的**消息 → 各自收件箱 = 天然的上下文裁剪点（订阅过滤）。

**③ 发布 / 订阅（pub-sub，按 topic 路由）**

- **形态**：A 发到主题（topic），所有订阅该主题的 Agent 都收到副本。**一对多、按内容/主题路由**。
- **实现**：AutoGen 的 topic pub/sub（`group_topic_*`）、MetaGPT `Environment.publish_message`（按 `send_to`/`cause_by` 路由）。
- **为什么用**：解耦到极致——发布者不知道订阅者是谁，加新订阅者不改发布者；适合「广播某类事件给所有关心者」。
- **局限**：路由规则（按什么 topic/字段）要定义好，否则广播过量；无顺序保证/难点名定向。
- **上下文视角**：**最危险**——全广播 = N 份共享历史复制膨胀；必须靠订阅过滤（`_watch`）、可见性规则、切组来**收窄**每个订阅者的上下文。

**TS 示例**：三种机制在代码里的「怎么传」各长什么样——

```ts
// ① 同步函数调用：阻塞、结果直接回
async function syncCall<A, R>(fn: (a: A) => Promise<R>, arg: A): Promise<R> {
  return await fn(arg);            // 等它跑完，拿回结果，调用方继续
}

// ② 邮箱 / 异步投递：投进 inbox 立即返回，谁空闲谁处理
type Msg = { from: string; to: string; text: string };
class Mailbox {
  private boxes = new Map<string, Msg[]>();
  send(to: string, m: Msg) { this.boxes.get(to)?.push(m); }      // 只投递，不阻塞
  drain(name: string): Msg[] { return this.boxes.get(name) ?? []; }
}

// ③ 发布 / 订阅：按 topic 广播给所有订阅者（一对多）
type Sub = (m: unknown) => void;
const topics = new Map<string, Set<Sub>>();
function subscribe(topic: string, s: Sub) {                        // 订阅
  topics.get(topic) ?? topics.set(topic, new Set());
  topics.get(topic)!.add(s);
}
function publish(topic: string, payload: unknown) {                // 发布
  topics.get(topic)?.forEach(s => s(payload));                     // 所有订阅者各收一份
}
```

> 三者正交于协作模型：同一个主管（M1）既可用①同步 `as_tool`，也可让子 Agent 用②邮箱**异步回报**——通信和协作是两条可拼装的轴。

#### 9.1.2 一张图:三种机制的传输形态

**图：三种通信机制的传输形态对比**

![三种通信机制的传输形态对比](/images/multi-agent-collaboration/fig5-communication.png)

> 细节扩展见邮箱专文：[agent-mailbox-communication.md](agent-mailbox-communication.md)。

#### 9.1.3 选择矩阵：什么时候用哪种

| 你的诉求 | 推荐机制 | 理由 |
|---|---|---|
| 简单、确定性、子任务少 | **同步函数调用** | 最易推理，主管(M1)保活跃收集结果 |
| 大量 Agent / 长耗时子任务 / 不阻塞 | **邮箱异步投递** | 解耦 + 水平扩展 + 可持久审计 |
| 广播事件给所有关心者 | **发布 / 订阅** | 一对多、加订阅者不改发布者 |
| 大量对等长跑异步（黑/群） | **邮箱 + 订阅结合** | 各收件箱 + 主题路由 |
| 需要断点续跑 / 事后审计 | **邮箱（落盘）** | 持久化是邮箱 vs 纯队列的关键 |
| 想在收件时压缩上下文 | **邮箱 + 订阅过滤（input_filter/_watch）** | 收件箱即裁剪点 |

#### 9.1.4 六协作模型 × 通信机制：完整组合表

| 协作模型 | 最常用通信 | 为什么 | 也可用 |
|---|---|---|---|
| **M1 Supervisor** | 同步函数调用（as_tool） | 主管需保持活跃、即时回收结果 | 邮箱（子 Agent 异步回报）|
| **M2 Handoff** | 同步移交（return agent） | 话筒交接本质是同步换了 active | 邮箱（移交也可异步消息）|
| **M3 Pipeline** | 同步产物传递（数据流） | 上一步产物即时给下一步 | 队列（链节点可异步缓冲）|
| **M4 Parallel-DAG** | 并发 + 共享 State（reducer） | 并行分支写同一份状态 | 队列（可选异步）|
| **M5 GroupChat** | 共享历史（broadcast） | 人人读写同一张便宜 | 订阅（按角色订阅）|
| **M6 Blackboard** | 订阅 / 邮箱 | 各取所需、订阅命中才进记忆 | 发布订阅 / inbox |

> **一句话**：通信机制和协作模型是**两条正交的轴，可自由拼装**——同一种协作模型（如同 M1 主管）既能用同步 as_tool，也能用邮箱让子 Agent 异步回报；同一种通信机制（如订阅）既能服务 M5 群聊，也能服务 M6 黑板。别把「协作」和「通信」混为一谈，也**别默认一种协作只能配一种通信**。

### 9.2 上下文膨胀谱：把六个模型放同一把尺子上

既然主线是「上下文」，把六个模型的**膨胀焦点**放到同一张表里，最能看清它们的本质异同：

**图：六模型「上下文膨胀焦点」对比**

![六模型「上下文膨胀焦点」对比](/images/multi-agent-collaboration/fig6-context-bloat.png)


**统一判断**：六种模型，本质都是在「**用合适的结构分工，来管理那一点上下文**」。每种模型的核心工程问题，就是这张表里对应那一行的「膨胀焦点 + 解法」——没有哪个模型是「免上下文膨胀」的，只是把膨胀搬到了不同的地方。

---

## 十、选型：你该怎么选

| 你的诉求 | 推荐模型 | 为什么 |
|---|---|---|
| 分工明确、角色清晰 | **M1 Supervisor** | 主管拆派，你的项目就在用 |
| 要并行提吞吐 | **M4 Parallel-DAG** | 无依赖并发，LangGraph 最强 |
| 固定流程、可复现 | **M3 Pipeline** | SOP 简单确定 |
| 意图路由 / 客服分级 | **M2 Handoff** | 话筒交接，轻量 |
| 多视角讨论 / 评审 | **M5 GroupChat** | 圆桌头脑风暴 |
| 大量对等长跑异步 | **M6 Blackboard** | 解耦最彻底 |
| 跨进程稳定执行 | **+ Temporal 底座** | 持久工作流垫底 |

**给你的最佳实践（personal-agent）**：
- **先自研 MVP（M1）**，痛了（断点续跑 / 并行写共享）再切 **LangGraph 的 reducer + checkpointer**。
- 需要异步/扩展 → 套消息队列/邮箱思想（本站 [异步多 Agent 系统](/blog/from-scratch-25-mq-multi-agent/)）。
- 跨系统 → A2A / MCP（本站 [MCP](/blog/mcp-model-context-protocol/) 与 [A2A](/blog/a2a-agent-to-agent/)）。

**TS 示例**：把上面的选型表编码成一个函数——输入诉求，给你推荐模型：

```ts
type Need =
  | '分工明确' | '并行吞吐' | '固定流程' | '意图路由'
  | '多视角评审' | '对等异步' | '跨进程稳定';

function pickModel(need: Need): string {
  switch (need) {
    case '并行吞吐':  return 'M4 Parallel-DAG (+ LangGraph reducer/checkpointer)';
    case '固定流程':  return 'M3 Pipeline';
    case '意图路由':  return 'M2 Handoff';
    case '多视角评审':  return 'M5 GroupChat';
    case '对等异步':  return 'M6 Blackboard';
    case '跨进程稳定': return 'M1 Supervisor + Temporal 底座';
    case '分工明确':
    default:          return 'M1 Supervisor'; // 你的 personal-agent，先自研这个
  }
}
// pickModel('并行吞吐') → 'M4 Parallel-DAG (+ LangGraph reducer/checkpointer)'
```

---

## 十一、用 Vercel `ai` SDK 落地核心概念（可运行 TS 示例）

前面是用框架/抽象讲原理，这一节**用你的技术栈（TypeScript + `ai` SDK + `@ai-sdk/openai`）**落地最核心的四个概念。完整可运行源码在 **`src/multi-agent-principles.ts`**（`npm run` 前先装 `ai @ai-sdk/openai zod`；核心逻辑不依赖真实 LLM 就能跑，配了 `OPENAI_API_KEY` 才会真调主管 demo）。

### 11.1 M1 · 主管：把子 Agent 封装成工具

主管的 LLM 调子 Agent，就像调一个普通工具，只拿回 `final_output`——这正是 `ai` SDK `tool()` 的天然形态：

```ts
export function delegateTool(sub: AgentSpec, executor: (prompt: string) => Promise<string>) {
  return tool({
    description: `委派任务给「${sub.name}」子 Agent，带回其最终结论`,
    parameters: z.object({ task: z.string() }),
    execute: async ({ task }) => ({ result: await executor(task) }),
  });
}
```

> 呼应 M1 三招的「只收 final_output」：`execute` 只回 `{ result: ... }`，不回子 Agent 的整段过程，主管上下文不膨胀。

### 11.2 M2 · 移交：用 tool 返回切换活跃 Agent

Handoff 同 OpenAI Swarm 的 `transfer_to_*`——一个工具返回「下一个 Agent 名」，外层循环据此切换下一位：

```ts
export function transferTool(routes: Record<string, string>) {
  return tool({
    description: '把对话移交给下一个 Agent（handoff）',
    parameters: z.object({ to: z.enum(Object.keys(routes) as [string, ...string[]]) }),
    execute: async ({ to }) => ({ handoff: routes[to] }),
  });
}
```

### 11.3 M4 · Reducer：把赋值改成「可交换的合并」

这是 M4（也是 LangGraph）最该抄的点——**并行写共享字段，靠 reducer 保证顺序无关**：

```ts
// 普通 append：顺序敏感，并发合并会丢/乱
const appendReducer = (l: string[], r: string[]) => [...l, ...r];

// 可交换合并：加排序，任意顺序结果一致 ✓
const unorderedReducer = (l: string[], r: string[]) =>
  [...new Set([...l, ...r])].sort();

// 验证顺序无关（commutative）
function isOrderIndependent(a: string[], b: string[], r: (l: string[], rr: string[]) => string[]) {
  const ab = JSON.stringify(r(r([], a), b));
  const ba = JSON.stringify(r(r([], b), a));
  return ab === ba;
}
// appendReducer → false（依赖顺序）；unorderedReducer → true（任意顺序一致）
```

### 11.4 上下文管理：Trim + 摘要压缩

对应第八课的两招，亮点是**摘要用第三人称包装成 user 消息、maxMessages 保持偶数**（保住成对结构）：

```ts
function trimWindow(msgs: Message[], max: number): Message[] {
  const even = Math.floor(max / 2) * 2;      // 强制偶数，保住 user/assistant 成对
  const sys = msgs.filter(m => m.role === 'system');
  const tail = msgs.filter(m => m.role !== 'system').slice(-even);
  return [...sys, ...tail];                   // 滑窗裁剪
}

function compress(msgs: Message[], max: number): Message[] {
  if (msgs.length <= max) return msgs;
  // 超限：把最旧的一批用模型压成摘要（第三人称旁白），塞回 user 位顶替
  const rest = msgs.filter(m => m.role !== 'system');
  const keep = rest.slice(-Math.floor(max / 2) * 2 - 1);
  const summary = summarize(rest.slice(0, rest.length - keep.length)); // 第三人称摘要
  return [...msgs.filter(m => m.role === 'system'), summary, ...keep];
}
```

> 想跑完整示例：上文第十一节的 TypeScript 片段（含 Handoff / Reducer / 上下文压缩；配 `OPENAI_API_KEY` 可跑主管 demo）。

---

## 十二、素材地图 & 源码佐证

这篇文章把所有结论都建立在**源码级调研**之上（每个「怎么实现的」都能在下层调研文件里找到类名/文件路径）。

| 类别 | 本站延伸阅读 |
|---|---|
| **多 Agent 入门（Orchestrator）** | [从零手搓 · 多 Agent 协作](/blog/from-scratch-10-multi-agent/) |
| **LangGraph 落地复盘** | [春风 AI 多 Agent 复盘](/blog/chunfeng-ai-langgraph-multi-agent/) |
| **异步 / 邮箱式扩展** | [异步多 Agent 系统](/blog/from-scratch-25-mq-multi-agent/) |
| **上下文压缩** | [安派多层会话压缩](/blog/anpai-agent-layered-conversation-compaction/) |
| **跨 Agent 协议** | [MCP](/blog/mcp-model-context-protocol/) · [A2A](/blog/a2a-agent-to-agent/) |
| **可点击交互架构图** | [六种模型交互图](/diagrams/multiagent-models-diagram.html) |
| **TS 片段（M1/M2/M4/压缩）** | 见本文第十一节代码块 |

---

> 一句话收束：**多 Agent 不是「多个大脑」的堆叠，而是「用合适的结构分工，把单一 Agent 的上下文爆炸问题，转变成一种你能管理的、位于特定点的上下文问题」**。理解每个模型的「膨胀点 + 解法」，你就真正理解了多 Agent。