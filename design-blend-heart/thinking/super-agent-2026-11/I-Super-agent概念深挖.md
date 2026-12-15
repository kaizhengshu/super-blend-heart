# I · Super-agent 概念深挖：它真正的贡献不是 Router/Worker

> 2026-11-22 · 讨论稿
> 材料：官方架构文章 + 开源原型 `deepseek-ai/dsh-superagent-prototype` 的 `docs/000–003`（哲学、领域模型、授权、执行）
> 结论先行：**Router/Worker 只是外壳；真正值钱的是它把「授权—工单—派工—报告—注意力」做成了领域模型。**

---

## 1. 它到底在解什么：三个瓶颈 → 三个解耦

| 瓶颈 | 现象 | 它的解耦 |
|---|---|---|
| **人的注意力** | 一个人同时盯 3–5 件事就到顶；模型再强也不会让人多长一个脑子 | 把「记着谁在干什么」搬到系统：Ticket 持有状态，人只看需要决策的地方 |
| **会话串行** | 一个 ReAct Loop 一次只能推进一件事；多开窗口又丢全局上下文 | Router（连续、全局）+ Worker（隔离、并发）分层；Session 变成实现细节 |
| **状态与环境耦合** | 设备休眠、进程重启、上下文窗口一满，工作就断 | 计算 / 持久状态 / 执行环境三者分离；外部 Watchdog 兜底 |

一句话：**它不是让 Agent 更聪明，是让 Agent 的「工作」脱离「会话」和「人脑」存在。**

原型的哲学写得更狠：

> Take as little human attention as possible, and give as much value as possible.
> 每一条消息、通知、提问、设置、面板元素都在花别人的注意力，给不出超过成本的价值就该删掉。

---

## 2. 领域模型：一张图看懂

```text
Source ──Trigger──▶ Thread ──┬──▶ Subscription fan-out ──▶ Ticket（上下文，不授权）
                             │
                             └──▶ Eval（Gate 确定性 + Assessment 模型）
                                      │ Decision: accept / stop / ignore / unavailable
                                      ▼
                                  Ticket + Mandate（授权：scope / strength / policy version）
                                      │
                                      ▼
                                  Assignment（pending → running → ended）
                                      │
                                      ▼
                                  Executor（一个 Session + 一个目录）
                                      │ Report: progress / waiting / ready / blocked / failed / dropped
                                      ▼
                                  Ticket 状态 ──▶ Channel（回消息 / PR / 评论）
                                      │
                                      └──▶ Attention（结构化提问，等人回答）
```

### 核心概念（按重要性）

| 概念 | 一句话 | 关键规则 |
|---|---|---|
| **Source** | 事件流（GitHub、飞书…） | 记读位、丢自己的消息、重启不重放 |
| **Trigger** | 一个不可变事件 | 幂等：同一 Trigger 接受两次只建一个 Ticket |
| **Thread** | 同一话题的 Trigger 序列 | 同一 Thread 同时只跑一个 Eval；可有多个 Ticket |
| **Eval** | 对一批 Trigger 的判断 | 两层：**Gate（谁能发起）+ Assessment（值不值得做）** |
| **Mandate** | 接单时授予的授权 | 不可变；记录 scope / strength / policy version / 命中的规则 |
| **Ticket** | 一个「被授权的工作单元」 | **只有 Eval 能创建**；状态独立于 Executor |
| **Assignment** | Ticket 绑定到一个 Executor 实例 | pending/running/ended，与 Ticket 生命周期独立 |
| **Report** | Executor 向 Ticket 汇报 | 六态：progress/waiting/ready/blocked/failed/dropped |
| **Attention** | 等人回答的结构化问题 | 不是自由文本；没有它，Ticket 卡在「等人」 |
| **Subscription** | Ticket ↔ Thread 多对多 | **扇出的是上下文，不授予任何新权限** |
| **Policy** | 版本化的准入规则 | 变更会丢弃在跑的 Eval、通知在途 Ticket，但**不撤销已有 Mandate** |

### 最值得抄的五条「反直觉」规则

1. **「人」不是领域概念。** 人只是 Trigger 上的 actor 元数据；白名单是 Source 的策略；跨平台身份映射是提示词文本。少一个实体，少一堆同步问题。
2. **Ticket 的状态不跟随 Session。** 因为 Ticket 可以换 Executor、可以恢复、可以被多人接手；Session 只是执行器。
3. **订阅不等于授权。** 订阅一个 Thread 只拿到上下文；能不能干活由 Mandate 决定。这两件事一旦合并，权限就会顺着「关注」泄漏。
4. **Policy 变更不取消在途工作。** 只通知、只影响恢复时的重新校验——因为「取消」会留下一半的活。
5. **「等待」属于 Source，不属于 Eval。** 「N 小时没人认领」这种条件应该由一个会等待的 Source 产生事件，Eval 永远不 sleep。

---

## 3. 七个关键设计决策（问题 / 做法 / 代价 / BH 能不能用）

### D1 Eval 两层：Gate 确定性 + Assessment 模型

- **问题**：每条消息都让模型判断，又贵又不稳；只靠规则又太死。
- **做法**：Gate 用确定性规则（发送者、是否 @、准入表）判「谁能发起、强度是 explicit 还是 inferred」；只有通过 Gate 的才交给模型做「值不值得做」的研判。
- **代价**：多一层配置（准入表），但换来可审计和成本可控。
- **BH**：**能直接用**。BH 现在只有「程序检查」没有「语义研判」，正好补成两层。

### D2 Mandate：授权是一个对象，不是一句提示词

- **问题**：Agent 一旦开始干活，凭什么继续？规则变了怎么办？谁能叫停？
- **做法**：接单时生成不可变 Mandate，记录授权范围、强度、依据的 Policy 版本、命中的规则；恢复前重新校验；**只有人能撤销**。
- **代价**：多一个对象、多一次校验；但这是「自主」能被信任的前提。
- **BH**：**没有**。BH 的 job 只有 `enabled/schedule`，没有「这次执行为什么是被允许的」。

### D3 Ticket 状态独立于 Session

- **问题**：会话崩了、换模型了、人接管了，工作状态就丢。
- **做法**：Ticket 自己定义状态（open/ended + stage），Assignment 独立记录；Session 只是执行器。
- **代价**：两套状态要同步；但换来可恢复。
- **BH**：**方向一致但没做到**。BH 的 run 状态就是执行状态，没有独立的「工单状态」。

### D4 Report 六态 + Attention 结构化

- **问题**：模型说「完成了」，到底是真完成、还是被阻塞、还是在等人？
- **做法**：固定六态报告；「等人」必须通过结构化字段提问（Attention），不能靠自由文本推断。
- **代价**：Executor 必须按 schema 汇报。
- **BH**：**有雏形**。`batch_completion` 五字段接近 Report，但缺少 `waiting/ready/dropped`，也没有 Attention 对象。

### D5 Subscription：上下文扇出，不授权

- **问题**：后续消息怎么到执行者手里，又不让「关注」变成「许可」？
- **做法**：Thread 上的消息扇出给所有订阅的 Ticket，**绕过 Gate、不授予新权限**；能不能做仍由 Mandate 决定。
- **代价**：要区分「上下文」与「授权」两套规则。
- **BH**：**没有**。BH 的题目录/会话没有订阅关系。

### D6 Stored work first：先落库，再执行

- **问题**：投递、启动、转发失败后，消息丢了怎么办？
- **做法**：所有副作用动作先持久化，再执行；失败按 2s 起、翻倍到 1min 重试；同类保持顺序。
- **代价**：多一张「待办工作」表。
- **BH**：**部分有**。trigger-queue 是队列，但没有「投递失败重试 + 顺序保证」。

### D7 accept mode：off / observe / auto，默认 observe

- **问题**：一上来就全自动，噪音和风险都不可控。
- **做法**：默认 `observe`——研判照做、但不接单，只记录「本来会接」；切 `auto` 需要人显式操作；每条主动接单必须命中一条人写的规则。
- **代价**：多一个开关和一段「观察期」。
- **BH**：**没有**。BH 的任务要么定时跑、要么手动触发，没有「候选—研判—接单」这条链。

---

## 4. 被它「拒绝」的概念，比它接受的概念更能说明品味

原型文档专门列了一节 Rejected concepts，每一条都值得读：

| 被拒绝 | 理由（原文意译） |
|---|---|
| 「人」作为实体、跨 Source 身份映射 | 人是 Trigger 元数据，白名单是 Source 的策略，映射是提示词 |
| Eval 自己调度延迟 Trigger | 需要等待的条件就是一个普通 Source，Eval 不该反向依赖 Source |
| Eval 的 waiting / revoked 状态 | 等待属于 Source；超时就重新排队或记 unavailable |
| 一个 Thread 只能有一个 Ticket | 一个话题可以承载多件独立工作 |
| Ticket 状态跟随 Session | Ticket 可换 Executor、可恢复，必须自己定义状态 |
| Policy 变更时取消在途 Ticket | 会留下半成品；应该记录并投递变更 |
| Executor 失败时锁死所有工具 | 会挡住人直接在 Session 里接手 |
| 从报告的自由文本推断「在等人」 | 分类要靠结构化事实 |

> 这套「拒绝清单」是这次调研里最值得学的部分：**设计的成熟度，往往体现在它明确不做什么。**

---

## 5. 和 BH 的映射：我们天然有什么，真正缺什么

先肯定你的判断：**BH 确实是「异构 Worker」的天然载体**，这一点比 Super-agent 原型还强。

### 5.1 BH 的天然优势（不是客套）

| BH 资产 | 对应 Super-agent | 为什么是优势 |
|---|---|---|
| `kind: prompt / workflow / script` | Worker 类型 | 原型只有一种 Executor（DSH Session）；BH 已经能按任务性质选「模型跑 / Pack 跑 / 脚本跑」 |
| Pack（方法 + 产物根 + 技能） | Executor preset | 原型只有 `standard` 一个 preset；BH 的 Pack 是「岗位说明书」，粒度更细 |
| `trigger-queue` + console-api fire-and-forget | Assignment 派工 | 已经有异步派工和排队，只是没有槽位/恢复语义 |
| `runs/<id>.json` + 状态机 | Ticket/Assignment 记录 | 已有持久化执行记录 |
| 题目录 + `topic-progress.md` | Thread + 上下文 | 已有「同一件事的连续上下文」载体 |
| `batch_completion` 五字段 | Report | 已经是结构化回传，只差状态枚举 |
| 融融监看（supervisor） | Watchdog | 已有外部监看雏形（轮次上限、needs_user） |
| token-meter + 归因 | 成本约束 | 原型只有 token 统计，没有归因 |

### 5.2 真正的缺口（按「不做就不能安全自动化」排序）

| 优先级 | 缺口 | 对应概念 | 现状 | 改造量 |
|---|---|---|---|---|
| **P0** | 结构化的「等人」与「报告状态」 | Attention + Report | `needs_user` 是终态；`batch_completion` 无 waiting/ready | 中（改状态机 + schema） |
| **P1** | 授权对象 | Mandate | 无 | 中（新对象 + 校验） |
| **P2** | 入口研判 | Eval（Gate + Assessment） | 只有程序检查，无语义研判 | 中（新模块） |
| **P3** | 事件源与话题 | Source + Thread | 只有 cron/手动/通知 | 大（事件总线） |
| **P4** | 派工槽位与恢复 | Assignment + worker slots | run 级并发，无槽位 | 中 |
| **P5** | 订阅扇出 | Subscription | 无 | 大（依赖 Thread） |

**一个反直觉的结论**：BH 不该先做 Router。**应该先做 Mandate + Report**——因为它们决定「能不能安全地自动跑」。Router 只是入口；没有授权模型，Router 越聪明越危险。

---

## 6. BH 版领域模型（草案）

不照搬命名，但保留语义：

| Super-agent | BH 叫法 | 落点 |
|---|---|---|
| Source | 触发源（cron / 控制台 / 通知 / 未来 IM） | `control/batch/` 扩展 |
| Trigger | 触发（trigger-queue 项） | 现有 |
| Thread | 题目录（`topicId`） | 现有 |
| Eval | **准入**（Gate + 研判） | 新模块 `bh-admission-lib` |
| Ticket | **任务组 / Mission** | 新实体（F 文档） |
| Mandate | **授权单**（scope/strength/policyVersion） | Mission 的子对象 |
| Assignment | **派工**（= 一次 run） | 现有 run 加 `assignmentId` |
| Executor | OpenCode session + workdir | 现有 |
| Report | **执行报告**（六态） | `result.md` 扩展 |
| Attention | **待人工决定** | 闸门对象（S 文档） |
| Subscription | **关注**（题目录 ↔ Mission） | 新增 |
| Policy | **准入策略**（审批规则 + 执行规范） | `control/batch/execution-standards.md` 扩展 |

---

## 7. 落地顺序（不是全做）

### v1：把「报告」和「等待」做对（2 周内）
- Report 六态：`progress / waiting / ready / blocked / failed / dropped`
- Attention 结构化：`{question, options, impact, deadline}`
- 闸门从「终态 + 通知」改成「可恢复 + 结构化提问」
- **验收**：一个任务停下来等人 3 天，恢复后能接着跑，且知道当时在等什么。

### v2：加「授权单」（2–3 周）
- Mission 创建时生成 Mandate：scope（系统/仓库/写范围）、strength（explicit/inferred）、policyVersion
- 恢复前重新校验；规则变更只通知、不撤销
- **验收**：把一条审批规则改严，在途任务不受影响，但恢复时被拦下。

### v3：加入口研判（3–4 周）
- Gate（确定性）+ Assessment（模型）
- 默认 `observe`，记录「本来会接」；切 `auto` 需显式
- **验收**：观察一周，能回答「它本来会接哪些活、为什么」。

### 暂缓
- Source/Thread/Subscription（事件总线）——等有 IM/PR 入口再说
- worker slots 的精细调度——等并发真的上来再说

---

## 8. 风险与「不抄」清单

| 风险 | 说明 | 对策 |
|---|---|---|
| 概念过重 | 12 个领域概念，BH 现在只有 3 个 | 只抄 4 个：Mandate、Report、Attention、Eval |
| 双状态同步 | Ticket 与 Session 两套状态容易不一致 | 先让 Report 成为唯一事实，Session 只是执行器 |
| 事件源工程量大 | GitHub/Feishu 接入是另一个量级 | v1 不接，先把控制台入口跑通 |
| 授权模型太细 | 准入表 + 规则 + 强度，配置成本高 | 先只做「谁可以发起」+「强度」，规则后置 |
| 观察期被跳过 | 直接开 auto，噪音和风险失控 | 默认 observe，切换需人操作并留记录 |

**不抄**：全渠道接入、跨设备执行环境、投机执行、完整的 worker slot 调度。

---

## 9. 一句话总结

> Super-agent 的 Router/Worker 是「形」，**Mandate / Report / Attention / Eval 才是「神」**。
> BH 已经有了最好的「工具体系」（Pack、脚本、提示词、run、监看），缺的是「授权与状态的形式化」。
> 先补神，再补形——否则 Router 只是一个更会分活的调度器，而不是一个能被信任的自主系统。
