---
title: PlantUML 后端架构图画法 · 系统化入门
date: 2026-12-08
excerpt: 面向已接触过 PlantUML/时序图、但 UML 关系画不溜的后端同学。用权益/活动/名单示例，一次补齐 ER 与类图，并覆盖状态机、流程控制与 !include 复用。
category: 后端
lang: zh
series: 全栈工程
seriesOrder: 13
---

> 面向「已接触过 PlantUML/时序图，但 UML 关系画不溜」的**后端**同学。
> 本文用一套通用业务示例（权益/Benefit、活动/Activity、名单），把 **ER 实体关系图**、**类图**这两块硬骨头带你一次补齐；顺带把状态机、流程控制、复用高阶也覆盖到。

**一句话核心**：PlantUML 是一门**用纯文本描述图的语言**（DSL）——你只写「谁、对谁、做了什么」，渲染引擎自动排版画图。它像"给图写注释"，而不是拖拽对齐。

> 为什么不放截图？因为 `.puml` 是**文本**，可以进 Git、可以 diff、可以 review——这是它碾压"截图贴文档"的根本原因。

---

## 课程总览

| 章节 | 主题 | 后端场景 |
|---|---|---|
| 1 | 上手：是什么 + 三种跑起来的方式 | 建立心智模型 |
| 2 | 时序图：一次调用跨系统如何递进 | 排查调用链 / 接口对接 |
| 3 | **ER + 类图** ⭐ | **建表设计 / 领域建模** |
| 4 | 状态机：实体状态如何流转 | 状态建模 |
| 5 | 通用套路：别名 / 注释 / 换行 / 翻页 | 让图更可读 |
| 6 | 流程控制：分支 / 循环 / 并行 / note | 画出逻辑分支 |
| 7 | 高阶：!include 复用 / 主题 / 宏 | 文档级复用 |
| 8 | 实战：把架构图沉淀进 doc/ | 产出可 review 的文档 |
| 附录 A/B/C | 术语表 · 语法速查 · 自测题 | 自查 |

---

# 第 1 章 上手

## 1.1 它是什么

PlantUML 是一个 **Java 写成的图渲染引擎**。你写 `@startuml` 文本，它解析成"图对象模型"，再调 **Graphviz** 自动布局成图。

**心智模型**：它不是绘图软件，是**一种描述图的语言**。你描述关系，它负责排版。

## 1.2 三个最核心要素（看懂任何 PlantUML 图）

```plantuml
' ① @startuml = 图的开头标志（@enduml 结束）
' ② participant X as 别名 = 声明"参与者/对象"，as 给短别名
' ③ 一整行「谁 对 谁 做了什么」 = 画一条关系
@startuml
participant A as 前端
participant B as 后端
A -> B: 发请求
@enduml
```

**任何图 = ① 开头标志 + ② 声明对象 + ③ 画关系线。** 记住这对，后面的图只是换了"对象类型"和"关系符号"。

## 1.3 和 Mermaid 对比（选型）

| | PlantUML | Mermaid |
|---|---|---|
| 图开头 | `@startuml` | Mermaid 代码块 |
| 复杂 UML（类/组件/状态机） | 表达力强、语法统一 | 各类图语法差异大 |
| 资料/生态 | 老牌齐全 | 更新更火 |
| 渲染 | 语雀 / IDE 插件 / CLI(Graphviz) | 语雀 / GitHub / IDE 原生 |
| 强项 | **UML 全家族**（类图/顺序/状态/组件） | 流程图、时序、甘特 |

**结论**：画**流程/时序** mermaid 更顺；画 **UML 家族**（类图、ER、状态机）PlantUML 更强——这是选择它的核心理由。

## 1.4 三种跑起来的方式

| 方式 | 入口 | 适合 |
|---|---|---|
| IDE 插件 | IDEA 装 `PlantUML Integration`，`.puml` 文件边区预览 | 写代码随手画，最常用 |
| CLI | `plantuml foo.puml -tpng`（需 java + graphviz） | 脚本 / CI 批量出图 |
| 在线 | plantuml.com 在线编辑 / 语雀内嵌渲染 | 快速分享、评审 |

> **主流做法**：本地 IDE 实时预览，最终把 `.puml` **文本提交进仓库**——diff 可见、可 review，这是它碾压截图的核心。

---

# 第 2 章 时序图（实战）

画的是**一次调用跨系统/跨对象如何递进**。

## 2.1 五大语法块

```plantuml
@startuml
' ① 声明参与者
' actor=人；participant=系统/进程/对象
actor "运营人员" as op
participant "前端门户" as fe
participant "后端门面服务" as gw
' boundary/control/entity 只是视觉样式差异
boundary "业务服务" as bs

' ② 实线同步调用 ->（请求）
op -> fe: 打开活动管理页
fe -> gw: POST /api/activity/list
' ④ 激活条：gw 开始"干活"
activate gw
gw -> bs: RPC 查询活动
activate bs
' ③ 虚线返回 -->
bs --> gw: 返回结果
' ⑤ 激活条结束
deactivate bs
deactivate gw

' ⑥ 注释
note right of gw: 编排逻辑示例
@enduml
```

**符号记忆锚点**：

| 符号 | 含义 |
|---|---|
| `->` | 实线 = 同步调用 / 请求 |
| `-->` | 虚线 = 返回 / 回调 |
| `activate/deactivate` | 执行条 = 这个对象"正在干活"的时长 |
| `note right/left of` | 在旁边加说明 |
| `... as 别名` | 声明对象 + 短别名（省字） |

## 2.2 关键技巧

**① 别名省字**：声明一次 `as gw`，后面全用 `gw`，图显示长名、你写短名。

**② 分组 `group`**：把一段流程框起来加标题。

```plantuml
@startuml
actor 用户 as u
participant 门户 as fe
participant 后端 as gw
group 鉴权阶段
  u -> fe: 登录
  fe -> gw: 校验会话
  gw --> fe: 通过
end
u -> fe: 进入页面
@enduml
```

> ⚠️ **实战红线**：若接口结果分 `SUCCESS / FAILED / UNKNOWN` 三态，且 `UNKNOWN`（结果未知）**严禁自动重试**——因为未知态下前面可能已执行成功，盲目重试会造成重复操作。**时序图也是契约表达**，别画出误导的重试逻辑。所以 `loop 重试` 在金融/发奖链路往往是禁区。

## 2.3 实战演练

补全下面这段"运营点保存活动，前端调门面，门面调业务服务落库"的时序图（故意有 4 处问题）：

```plantuml
@startuml
participant "前端" as fe
participant "后端门面" as gw
participant "业务服务" as bs
fe -> gw: POST /api/activity/save
gw --> bs: RPC save
bs --> gw
activate gw
deactivate gw
@enduml
```

**问题点**（答案见附录 C）：
1. `gw --> bs` 用了虚线返回，但这是**同步调用**，应是 **实线 `->`**；虚线该用于 `bs --> gw` 的返回。
2. `activate gw` 放在所有箭头**之后**，变成 gw 已返回才画执行条，错位。应紧跟 `fe -> gw` 之后。
3. 缺 `activate/deactivate bs`（bs 干活时也该有执行条）。
4. `bs --> gw` 返回缺消息文字（应写 `: 返回结果`）。

---

# 第 3 章 ER 实体关系图 + 类图（重点）

> **最重要的心智模型**：**ER 和类图共用一套 `class` 声明语法和一套"关系符号"**。你掌握"声明实体 + 写关系符号 + 标注基数"，就能同时画表结构和领域模型。差别只在"画的是表还是类""强调基数还是依赖方式"。

## 3.1 声明一个"实体/类"

```plantuml
@startuml
class Benefit {
  ' 字段；+public -private #protected
  + int id
  + string name
  - string code
  ' 方法（类图常用；ER 图一般只写字段）
  + void publish()
}
class Activity {
  + int id
  + string title
}
@enduml
```

## 3.2 关系的核心：一串符号，一套逻辑

在两实体名之间写"连接线符号"：

| 符号 | 含义 | 语义 |
|---|---|---|
| `A -- B` | 关联 | A 和 B 有关系（最朴素） |
| `A "1" -- "0..*" B` | 关联 + **基数** | 一个 A 对应 0..多个 B |
| `A o-- B` | 聚合 | A 包含 B，但 B 可独立存在（空心菱形在 A 侧） |
| `A *-- B` | 组合 | A 强拥有 B，B 离开 A 无意义（实心菱形） |
| `A <|-- B` | 继承/泛化 | B 是 A 的子类 |
| `A ..> B` | 依赖 | A 用到了 B（虚线箭头） |

> ER 图里**只用前两行**（关联+基数），其余是类图/OOP 的词汇。

## 3.3 ER 实体关系图实战

「权益 Benefit / 活动 Activity / 名单文件」，画实体关系 + 基数：

```plantuml
@startuml
' 隐藏圆点，更接近表格风格
hide circle

entity "benefit 权益" as benefit {
  * id : int <<PK>>
  --
  * name : string
  * code : string
  * status : int
}

entity "activity 活动" as activity {
  * id : int <<PK>>
  --
  * title : string
  * activity_type : string
  * schedule_time : datetime
  * benefit_id : int <<FK>>
}

entity "audience_file 名单文件" as file {
  * id : int <<PK>>
  --
  * activity_id : int <<FK>>
  * file_key : string
  * row_count : int
}

' 关系 + 基数
' 1 个权益被 0..多个活动消费
benefit "1" -- "0..*" activity
' 1 个活动关联 0..1 个名单文件
activity "1" -- "0..1" file
@enduml
```

**读法**：
- `benefit "1" -- "0..*" activity` → **一个权益，被 0 到多个活动消费**。
- `activity "1" -- "0..1" file` → **一个活动，关联 0 到 1 个名单文件**。
- 基数线写在**两端**，端点在谁侧就是"谁这一条对应另一侧几条"。

**字段上的 `<<PK>>` / `<<FK>>` 标签是什么**：`<<...>>` 叫 **stereotype（构造型/标签）**，只是给字段附加一个视觉标注，**让看图的人一眼看出主外键**——PlantUML 不会真的建表或校验约束，真正的约束在建表 SQL 里。约定如下：

| 标签 | 全称 | 含义 | 怎么用 |
|---|---|---|---|
| `<<PK>>` | **Primary Key** | 主键 | 每张表唯一标识一条记录，通常第一个字段 `id : int <<PK>>` |
| `<<FK>>` | **Foreign Key** | 外键 | 指向另一张表的主键，表达"这条记录属于谁"，如 `benefit_id : int <<FK>>` |
| `<<UK>>` | **Unique Key** | 唯一键 | 取值在整表不能重复（但可空），如 `file_key`、手机号等业务唯一字段 |

> 💡 **规律**：一张表通常**有且仅有一个 `<<PK>>`**；可能有 0 或多个 `<<FK>>`（每指一张别的表就一个）、0 或多个 `<<UK>>`。画图时给每个有业务唯一性的字段都标上 `<<UK>>`，比只标主外键更能暴露潜在问题（比如忘了唯一索引）。

> ⚠️ **最易踩坑——基数的左右是"从谁看谁"**：`benefit "1" -- "0..*" activity` 要从左往右读"一个 benefit 对应 0..* activity"。若写成 `benefit "0..*" -- "1" activity`，意思就反了。**先想清"谁是一、谁是多"再下笔**。

## 3.4 类图视角（领域模型）同语法不同表达

```plantuml
@startuml
class BenefitManager {
  - BenefitRepository repo
  + saveDraft(form): Result
  + publish(id): Result
}
class BenefitRepository <<interface>> {
  + create(bean): Result
  + update(id): Result
}
class BenefitRepositoryImpl {
  - rpc BenefitRpcService
  + create(bean): Result
}

' 实现类实现接口
BenefitRepository <|.. BenefitRepositoryImpl
' 依赖：调用了 repo
BenefitManager --> BenefitRepository
' 依赖：RPC 下游
BenefitRepositoryImpl ..> BenefitRpcService
@enduml
```

**ER vs 类图对照表**：

| 关注点 | ER 实体关系图 | 类图 Class |
|---|---|---|
| 一句话 | 表与表**怎么连** | 类与类**怎么依赖/复用** |
| 常写内容 | 字段、主外键、`1..*` 基数 | 方法签名、可见性、`<|--` 继承、`..>` 依赖 |
| 最常见符号 | `--` + 基数 | `<|--` 继承、`o--` 聚合、`..>` 依赖 |
| 用途 | 建表设计、数据模型审查 | 领域建模、依赖可读、方案评审 |

## 3.5 这类图最该记住的 5 个捷径

1. `entity "表名" as 别名` —— 用 `entity` 声明"表"（比 `class` 更像表），`as` 取短别名省字。
2. `"1" -- "0..*"` —— 关联 + 基数，ER 图的 90%。
3. `--` 两边都认识彼此；`..>` 单方向依赖（A 用到 B，B 不知道 A）。
4. `<<PK>>` `<<FK>>` `<<UK>>` 用 stereotype 给字段打标签（主键/外键/唯一键），一眼看出约束关系。
5. **关系两端各写各的基数**，永远从"这一端的一条记录"去数另一端。

> 若要画 `form / DO / VO` 转换关系：把三者各声明为一个 entity/class，用 `..>`（或 `--`）连起来标注"转换"即可。

---

# 第 3 章附录：数据库图专题

真实工作里，数据库图还要回答：**表有哪些字段、哪些索引、字段约束、状态枚举值怎么落库**。下面给 4 个可直接套用的模板。

## 附 3.A 表结构全景图（字段 + PK/FK/UK + 索引标记）

把索引字段标出来、用注释写清默认值/非空。索引在 PlantUML 里没有内置符号，惯例用 `<<IDX>>` 标在字段后面（和 PK/FK/UK 一样只是标签）。

```plantuml
@startuml
hide circle
skinparam linetype ortho

entity "benefit 权益" as benefit {
  * id : bigint <<PK>>
  --
  ' 权益名称，非空
  * name : varchar(64)
  ' 业务编码，外部约束
  * code : varchar(32)
  ' 0草稿 1已发布 2已终止
  * status : tinyint
  ' 创建时间
  * gmt_create : datetime
  ' 更新时间
  * gmt_modified : datetime
}
entity "activity 活动" as activity {
  * id : bigint <<PK>>
  --
  * title : varchar(128)
  ' 按类型筛活动
  * activity_type : varchar(32) <<IDX>>
  ' 定时发放时间
  * schedule_time : datetime
  ' 关联权益，按权益查活动
  * benefit_id : bigint <<FK>> <<IDX>>
  ' 活动状态
  * status : tinyint
}
entity "audience_file 名单文件" as file {
  * id : bigint <<PK>>
  --
  ' 查某活动的名单
  * activity_id : bigint <<FK>> <<IDX>>
  ' 文件在对象存储的唯一键
  * file_key : varchar(256) <<UK>>
  * row_count : int
  * upload_time : datetime
}
benefit "1" -- "0..*" activity
activity "1" -- "0..1" file
@enduml
```

> ⚠️ 注意 `*` 在表结构里表示"**非空/必填**"；`-` `#` 是面向对象可见性符号，**画表结构一般不直接用，统一用 `*` 更直观**。
> ✍️ 为了稳妥，本图**所有注释都写成独立整行**（`' ` 独占一行），而不是跟在字段后面——见第 5 章 §5.2 的"避免行尾注释"。

## 附 3.B 组合主键 / 联合唯一键

有些表没有单列主键，而是**两列合起来唯一**（如"活动 × 名单文件"关系表）。`<<PK>>` 同时标两列可表达组合主键，`<<UK>>` 标组合唯一。

```plantuml
@startuml
hide circle
entity "activity_file_rel 活动-名单关系表" as rel {
  ' 代理主键
  * id : bigint <<PK>>
  --
  ' 组合唯一键 1/2
  * activity_id : bigint <<FK>>
  ' 组合唯一键 2/2
  * file_id : bigint <<FK>>
  ' 上面 activity_id + file_id 联合唯一，避免重复关联
  <<UK:(activity_id,file_id)>>
  * gmt_create : datetime
}
entity "audience_file 名单文件" as file {
  * id : bigint <<PK>>
  --
  * file_key : varchar(256)
}
entity "activity 活动" as activity {
  * id : bigint <<PK>>
  --
  * title : varchar(128)
}
activity "1" -- "0..*" rel
file "1" -- "0..*" rel
@enduml
```

> 💡 字段上写 `<<PK>>` 是单列主键；要表达**多列组合键**，常见写法是在 entity 内部单独写一行 `<<UK:(col1,col2)>>` 作为注记（如上）。PlantUML 没有内置"组合主键"图形语义，靠标签+注释传达即可。

## 附 3.C 建表语句 ⇄ ER 图对照

同一张表，一段 SQL、一段 ER 图，**字段名一一对应**。**一个代码块只放一种语言**：SQL 放 sql 代码块、图放 plantuml 代码块，相邻摆放。

**① 建表 SQL：**

```sql
CREATE TABLE benefit (
  id            BIGINT      PRIMARY KEY,
  name          VARCHAR(64) NOT NULL,
  code          VARCHAR(32) NOT NULL,
  status        TINYINT     NOT NULL DEFAULT 0,
  gmt_create    DATETIME    NOT NULL,
  KEY idx_code (code)
);
```

**② 同一张表的 ER 图：**

```plantuml
@startuml
hide circle
entity "benefit 权益" as benefit {
  * id : bigint <<PK>>
  --
  * name : varchar(64)
  * code : varchar(32)
  * status : tinyint
  * gmt_create : datetime
}
entity "activity 活动" as activity {
  * id : bigint <<PK>>
  --
  * title : varchar(128)
  * benefit_id : bigint <<FK>>
}
benefit "1" -- "0..*" activity
note right of benefit : code 上有索引 idx_code
@enduml
```

> ⚠️ **为什么不能把 SQL 塞进 `note ... end note`**：Markdown 里代码块的开始/结束标记是三个反引号。如果把它写进 note 内部，Markdown 会把它当成**外层代码块的结束标记**，于是 plantuml 块被提前截断——`end note`、`@enduml` 和 SQL 都掉到代码块外面变成裸文本，图直接报 `Syntax Error`。
> ✅ 结论：**SQL 和 ER 图分两个代码块相邻摆放**，靠字段名对应即可。

## 附 3.D 状态字典值分布

数据库里 `status` 常是 `0/1/2` 数字，业务含义得看字典。把"字段值 → 业务含义"直接标在图上，评审时不用翻代码：

```plantuml
@startuml
hide circle
entity "benefit 权益" as benefit {
  * id : bigint <<PK>>
  --
  ' 见下方字典
  * status : tinyint
  * name : varchar(64)
}
entity "activity 活动" as activity {
  * id : bigint <<PK>>
  --
  ' 见下方字典
  * status : tinyint
  ' BATCH_REWARD 等
  * activity_type : varchar(32)
}
benefit "1" -- "0..*" activity

note right of benefit
  **benefit.status 字典**
  - 0 = DRAFT 草稿
  - 1 = PUBLISHED 已发布
  - 2 = TERMINATED 已终止
  - 3 = LOCKED 锁定（并发冲突）
end note

note right of activity
  **activity.status 字典**
  - 0 = DRAFT 草稿
  - 1 = SCHEDULED 待发放
  - 2 = RUNNING 发放中
  - 3 = FINISHED 已完成
  - 4 = TERMINATED 已终止
end note
@enduml
```

> 💡 **为什么要画字典**：数字状态码是"无信息量的字段"，必须配合字典才能被非开发人员（PM/测试）读懂。把字典直接挂到 ER 图的 note 上，是**评审最省沟通成本**的画法。

## 附 3.E 数据库图常见约定速查

| 需求 | 做法 |
|---|---|
| 标主键 | 字段加 `<<PK>>`，放最上面 |
| 标外键 | 字段加 `<<FK>>` |
| 标唯一键 | 字段加 `<<UK>>` |
| 标索引 | 字段加 `<<IDX>>`（自定义标签，纯视觉） |
| 组合主键/唯一 | entity 内单独一行 `<<UK:(a,b)>>` 注释 |
| 字段注释 | 字段后整行注释 `' 说明`（**避免行尾 `' `**） |
| 状态码字典 | `note right of 表 ... end note` |
| 建表 SQL | 独立 sql 代码块 + 相邻 ER 图（**别塞进 note**） |
| 少线交叉 | `skinparam linetype ortho`（正交线，表多时更清晰） |

---

# 第 4 章 状态机 stateDiagram

画**业务对象的状态如何流转**（配 ER 使用：表字段 `status` 的状态迁移）。

## 4.1 语法

```plantuml
@startuml
' [*] 是开始点
[*] --> draft
draft --> published : 发布
draft --> terminated : 终止
published --> published : 再发布
published --> terminated : 终止
' [*] 也是结束点（可省）
terminated --> [*]
@enduml
```

## 4.2 实战：权益状态流转

```plantuml
@startuml
state "草稿" as draft
state "已发布" as published
state "已终止" as terminated
state "锁定" as locked

[*] --> draft : 创建
draft --> published : saveAndPublish
published --> published : 编辑再发布
published --> terminated : terminate
published --> locked : 字段被锁（乐观锁冲突）
locked --> published : 解锁
terminated --> [*]
@enduml
```

**关键点**：
- `[*]` = 起点（和可选的全局终点）。
- `状态 --> 状态 : 触发事件` —— 箭头指向新状态，冒号写**触发条件/动作**。
- 可以用 `state "显示名" as 短名` 换显示名与别名。
- 分支：一个状态可多条出边（如 draft 可发布/可终止）。

## 4.3 复合状态、分叉

```plantuml
@startuml
state "已发布" as published {
  state "展示中" as showing
  state "活动中" as running
}
showing --> running : 到达计划时间
@enduml
```

---

# 第 5 章 通用套路（让图更可读）

## 5.1 常量与别名

- `as 短名`：对象声明处起别名，正文全用短名。
- `@enduml` 前可用 `!theme` 换主题（见第 7 章）。

## 5.2 注释

- **整行注释**：行首写 `'` 单引号独占一行，如 `' 我是注释`（⚠️ 单引号**只支持整行注释，不支持写在语句后面当行尾注释**——行尾 `' xxx` 会被当成语句内容，导致语法报错）。
- 想在语句后面加说明，用 `note`：`note right of 对象: 文字`。
- 节点旁的说明：`note right of 对象: 文字` / `note left of 对象` / `note over A, B`（横跨 A 到 B）。

## 5.3 文字换行

在字符串里用 `\n` 换行，或用 `<br>`。

```plantuml
@startuml
participant "后端门面\n服务" as gw
@enduml
```

## 5.4 颜色 / 样式

```plantuml
@startuml
' 参与者背景色
participant gw #FFCCCC
note right of gw #lightyellow : 高亮提醒
@enduml
```

> 配色规范：**主题统一**、高亮色只用在"关键/异常"节点，别整图彩虹。

## 5.5 翻页 / 分页

- `page` 指定每页最大高度（`@startuml` 后加 `page "第 %page% 页"`）。
- 或用 `newpage` 手动分页。
- 大图优先**拆成多个小图**，别硬拼一张。

---

# 第 6 章 流程控制（分支·循环·并行·note）

时序图里表达"逻辑分支"的方式。

## 6.1 条件分支 alt / else

```plantuml
@startuml
participant gw as 门面服务
participant bs as 业务服务

gw -> bs: RPC 调用
alt resultCode == SUCCEEDED
  bs --> gw: 返回 data
else resultCode == FAILED
  bs --> gw: 返回 errorInfo
' 结果未知，需要弹窗确认，严禁自动重试
else resultCode == UNKNOWN
  bs --> gw: 未决态提示
end
@enduml
```

> 注意：`alt ... else ... end` 用 `end` 收尾（不是 `endif`）。

## 6.2 循环 loop

```plantuml
@startuml
participant gw as 门面服务
participant bs as 业务服务
loop 对每个名单行 处理一次
  gw -> bs: 发奖
  bs --> gw: 结果
end
@enduml
```

## 6.3 并行 par

```plantuml
@startuml
participant gw as 门面服务
participant a as 服务A
participant b as 服务B
par 并行查询
  gw -> a: 查权益
  gw -> b: 查产品
end
@enduml
```

> `par ... end` 同样用 `end` 收尾。

## 6.4 note 实用姿势

- 异常/关键逻辑：`note over gw : 这里做乐观锁判定`
- 跨对象说明：`note over a, b : 这段是同一个事务`

> 📌 `alt/loop/par/note` 示例多为**语法片段**：要独立运行，需外包 `@startuml ... @enduml`，并确保 `alt/loop/par` 各自都以 `end` 收尾。

---

# 第 7 章 高阶：复用与主题

## 7.1 `!include` 复用

把公共对象声明抽到一个文件，多图引用，**改一处全局生效**。`!include` 写在 `@startuml` **之前**，它把别的 `.puml` 文件内容"粘贴"进来。

**① 先建公共文件 `common.puml`**（和主图放同一目录）：

```plantuml
' common.puml —— 公共声明，被多个主图 !include
' 注意：本文件不要写 @startuml/@enduml！
!define 关键参与方 participant
actor 运营人员 as op
participant "后端门面" as gw
```

**② 主图用它** —— 这个代码块是**自包含、可直接预览渲染**的版本。标了注释的是"被 include 进来"的部分：

```plantuml
@startuml
' ══ 以下片段 ≍ common.puml 的内容 ══
!define 关键参与方 participant
actor 运营人员 as op
participant "后端门面" as gw
' ══ 上面片段 ≍ common.puml ══
op -> gw: POST /api/activity/list
@enduml
```

✅ 主图开头就拿到了 `op`、`gw` 和 `!define` 的别名——**这些就是 `common.puml` 里声明、被 `!include` 粘贴进来的**。多张主图写同一段，只需改 `common.puml` 一处，全部生效。

> ⚠️ **为什么上面没用真正的 `!include common.puml`？** 因为 `cannot include common.puml` 的根源是：**在线预览/在线服务器没有你本地那个文件**，远程读不到就报错。`!include` 只能在**本地跑 plantuml.jar、且把两个文件放同一目录**时生效。想本地真跑：
>
> ```bash
> java -jar plantuml.jar -svg 你的主图.puml
> ```
>
> 主图文件第一行写 `!include common.puml` 即可。

> 📌 **实战建议**：真正用 include 时拆成 `participants.puml`（参与者）、`relations.puml`（关系），主图 `!include participants.puml`、`!include relations.puml`，一处修改全局生效。

## 7.2 主题 `!theme`

```plantuml
@startuml
!theme cerulean-outline
@enduml
```

常用主题：`default`、`plain`、`cerulean`、`handwritten`（手写风）、`spacelab`。

## 7.3 宏 / 预处理

```plantuml
!define HEAD(name) class name <<示例>>
HEAD(Foo)
```

更多：`%` 内置函数、`!if` 条件、`!procedure`。**新手阶段建议先跳过宏，够用 `!include` + `!theme` 即可。**

---

# 第 8 章 实战：把架构图沉淀进 doc/

## 8.1 后端项目的落地姿势

1. **`.puml` 源码进仓库**，配 `docs/architecture/` 目录，text diff 可 review。
2. **CI 批量出图**：`plantuml -tsvg docs/architecture/**/*.puml`，产出 svg 供文档引用。
3. 正文用渲染出的图，source 永远留 `.puml`——**改一点重新渲染，不撕图重画**。

## 8.2 实战清单（对照自查）

- [ ] 一次画"谁多谁少"想清楚再写基数。
- [ ] 时序图看清 `->`（调用）与 `-->`（返回）、activate 位置。
- [ ] 分支都用 `alt/else`，用 `end` 收尾。
- [ ] 状态机用 `[*]` 起点、状态间 `--> : 触发事件`。
- [ ] 通用对象用 `!include` 复用。
- [ ] 注释都用单引号 `'`。

---

# 附录 A · 术语表

| 术语 | 一句话解释 |
|---|---|
| DSL | Domain-Specific Language，领域专用语言——PlantUML 就是"画图的 DSL"。 |
| Participant | 时序图中的"参与者"（人/系统/对象）。 |
| 激活条 | activate/deactivate 画出的竖向长条，表示对象正在执行。 |
| 基数 (Cardinality) | 实体关系里的"几对几"，`1..*` 等。 |
| ER 图 | Entity-Relationship，实体关系图，表达数据表间关系。 |
| 聚合/组合 | 两种"包含"关系：聚合(B 可独立)、组合(B 依赖 A 存在)。 |
| 泛化 (Generalization) | 继承关系，`<|--`。 |
| Graphviz | 开源自动布局引擎，PlantUML 靠它排版。 |

# 附录 B · 语法速查卡

| 想画 | 写法 |
|---|---|
| 开始/结束 | `@startuml` ... `@enduml` |
| 注释 | `' 注释` |
| 时序-参与者 | `participant X as 别名` |
| 时序-调用/返回 | `A -> B: msg` / `B --> A: reply` |
| 时序-执行条 | `activate B` / `deactivate B` |
| 时序-分支 | `alt..else..else..end` |
| 时序-循环/并行 | `loop..end` / `par..end` |
| 实体/类 | `entity "表" as x { 字段 }` / `class X {}` |
| 主外键标记 | `<<PK>>` / `<<FK>>` / `<<UK>>` / `<<IDX>>` |
| 关联+基数 | `A "1" -- "0..*" B` |
| 继承 | `Sub <|-- Base` |
| 聚合/组合 | `A o-- B` / `A *-- B` |
| 依赖 | `A ..> B` |
| 状态机 | `[*] -> s1`、`s1 --> s2 : 事件` |
| note | `note right of X: 文字` |
| 复用 | `!include common.puml` |
| 主题 | `!theme cerulean` |

# 附录 C · 自测题

**Q1**：ER 图里 `A "1" -- "0..*" B` 读作什么？反过来写会怎样？

**Q2**：聚合 `o--` 与组合 `*--` 的区别一句话是什么？

**Q3**：时序图里 `A -> B` 与 `A --> B` 分别表达什么？`activate B` 该放在哪里？

**Q4**：状态机里 `[*]` 起什么作用？何时需要它？

**Q5**：你的权益域里"草稿→发布→终止"用状态机怎么写基础的 3 条迁移？

---

<details>
<summary>答案（点开）</summary>

**A1**：读作"一个 A 对应 0..多个 B"；反写成 `A "0..*" -- "1" B` 意思就反了（变成一个 A 对应 1 个 B、且基数混淆）。先想清谁一谁多。

**A2**：聚合 = 整体与部分可分离（部分能独立存在）；组合 = 部分离开整体无意义、由整体强拥有。判决依据"删了整体，部分还活着吗"。

**A3**：`->` 同步调用/请求，`-->` 返回/回调。`activate B` 放在 **B 被第一次调用的那条消息之后**（不是"随便放在某箭头前"），到 `deactivate` 结束。

**A4**：`[*]` 是状态机的**起始节点**（可选全局终点）。一个对象必然有初始态，所以起点必画；终点可不显式标。

**A5**：
```plantuml
[*] --> draft
draft --> published : saveAndPublish
published --> terminated : terminate
```
（按你的业务，草稿、已发布、已终止三个状态即可。）
</details>

