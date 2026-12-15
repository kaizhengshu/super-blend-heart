# N · CoworkOS 研究：它最像我们想要的「Mission 运行时」

> 2026-11-23 · 基于 RUC-NLPIR/CoworkOS 源码、架构文档、Product API 与 arXiv 2611.03178
> 先分清两个同名项目：本文主角是 **RUC-NLPIR/CoworkOS**（研究型 cowork harness），不是 **CoWork-OS/CoWork-OS**（桌面 AI 应用）。

---

## 0. 结论

**CoworkOS 是目前看到的、和「Mission + 人机在环 + 长程执行」最接近的架构参考。**

它的三层——**Main Agent / Coordinator Runtime / Subagents**——几乎就是我们想要的：

| CoworkOS | 我们的 Mission |
|---|---|
| Main Agent | Mission 编排者（规划、委派、验收） |
| Coordinator Runtime | Mission 控制面（派工、状态、持久化） |
| Subagents | 节点执行者（Pack / OpenCode / openJiuwen） |
| Task / Goal | 题 + Mission |
| Evidence contract | 节点报告 / 验收 |
| Durable Inbox + checkpoint | Attention + 恢复 |
| Shared artifact + revision CAS | 人直接改产物，与 Agent 协作 |

**但它不能直接当 BH 的控制面**：它是本地单用户 harness（CLI/Web/Electron），没有 topic/job/continue，也没有多租户与服务化调度。它是**架构参考 + 可能的节点执行器**，不是 BH 的替代品。

---

## 1. 先分清两个 CoworkOS

| | **RUC-NLPIR/CoworkOS** | **CoWork-OS/CoWork-OS** |
|---|---|---|
| 定位 | 研究型 cowork harness（长程 + HITL） | 桌面 AI 应用（本地优先） |
| 形态 | CLI / Web / Electron，单用户 | macOS/Windows 桌面，Linux CLI |
| 语言 | JavaScript / TypeScript | 未细查（Node/Electron 生态） |
| 许可证 | MIT（论文 CC BY-NC-SA） | MIT |
| 社区 | 179★，created 2026-11-03 | 554★，3,753 downloads |
| 关键能力 | Main/Coordinator/Subagent、证据契约、durable inbox、共享产物 | Bots、Schedules、审批、频道（Slack/WhatsApp/Telegram） |

**CoWork-OS 的 Bots + Schedules + Approvals 很像 BH 的「定时任务 + 融融监看 + 审批」，但它是独立的桌面应用，接进来会形成第二套控制面。** 本文只把它作为产品参照，不展开。

---

## 2. RUC CoworkOS 是什么

一句话：**面向长程、人机在环工作的开源协作运行时**，帮人和 Agent 把复杂项目从规划推进到「经过验证的产物」，覆盖代码、研究、文档、演示、CAD、Blender、科学计算。

关键事实：

- 安装：`npx coworkos-app@latest desktop install`（macOS）或 `npm i -g coworkos-app` + `coworkos init`。
- 单用户、本地、`127.0.0.1`，Host/Origin + 本地 token 认证；**不支持远程/多用户**。
- 代码结构：CLI / Dashboard / Runtime / ProcessHost / Pi integration / Applications / Software / GUI / Workspace。
- 底层执行器是 **Pi**（`.pi/extensions`、`PiSession`），不是 OpenCode。
- 论文：12 个 benchmark、6 类真实应用，和 Codex / DeepSeek Harness 等对比，**有竞争力**；RSI 案例把 Qwen3.6-35B-A3B 在 8 个 benchmark 上的平均分从 **33.19 提到 42.95**。

> 注意：论文摘要只说「competitive」，没有在摘要里给具体排名；不要把它理解成全面超过 Codex。具体分数要看论文表格。

---

## 3. 三层运行时：Main / Coordinator / Subagents

### 3.1 Main Agent：唯一对用户负责的人

- 解释目标、直接执行、修改进行中的工作；
- 决定何时委派、委派给谁、验收什么；
- 保留全局上下文，是「最终解释权」；
- 可以同步或异步委派。

### 3.2 Coordinator Runtime：控制面

- 组装 assignment：目标、约束、能力、期望证据；
- 分发子任务，跟踪生命周期；
- 把「报告 + 证据引用 + 执行状态」带回 Main，**不合并上下文**；
- 维护 assignments、执行状态、pending feedback 的持久状态；
- 支持中断、恢复、checkpoint。

### 3.3 Subagents：限定范围的执行者

- 独立上下文；
- 拿到 bounded background + granted tools/resources + skill catalog；
- 返回 `(report, artifact references, execution status)`；
- 不拥有全局决策权。

### 3.4 与我们 Mission 的映射

```text
Main Agent        →  Mission Orchestrator（规划/委派/验收）
Coordinator       →  Mission Control（状态机/派工/恢复/Inbox）
Subagent          →  Node Executor（Pack/OpenCode/openJiuwen）
Evidence contract →  Report + Mandate 的执行边界
Durable Inbox     →  Attention / 回调
Checkpoint        →  Mission 状态持久化
```

**这比 DSH Super-agent 的 Router/Worker 更贴近「执行中的 Mission」**：DSH 强在任务治理，CoworkOS 强在长程执行与持久化。

---

## 4. 七个真正值得抄的机制

### 4.1 委派 = 证据契约

论文把 delegation 定义成 **evidence contract**：Main 明确目标、约束、能力、以及边界处期望的证据形式。

对我们：Mission 派工不能只给 `prompt`，必须带 **acceptance / evidence 要求**。节点报告要能回答「做了什么、产物在哪、还有什么不确定」。

### 4.2 异步委派 + 持久 Inbox

异步 `call_subagent` 返回 acknowledgement + id；结果进 Main 的 durable Inbox，在后续决策边界被吸收。

对我们：Attention 不是「卡住等人」，而是 **inbox 里的一条待处理事件**；Main 可以继续做别的，不必阻塞。

### 4.3 Checkpoint + 恢复

- Runtime 持久化 Task/Run 事件与 checkpoint；
- 进程退出后，未完成任务保持可恢复；
- 恢复时继续同一会话，不丢工具结果；
- `resume: true` 可以重放原始请求（含原模型/协议）。

对我们：Mission 的 tick 必须幂等，节点状态落盘，重启后从 checkpoint 继续——这正是 BH 目前缺的。

### 4.4 共享产物 + revision CAS

人和 Agent 编辑同一份文档/CAD/Blender 场景；写入用 revision CAS，冲突返回 409，不覆盖手改；undo 是新 revision。

对我们：Attention 之外，**人可以直接改产物**；Mission 的节点结果不能是「一次性文本」，要支持 revision 与人工修改。

### 4.5 Durable Goal + Monitors

- `WatchProgram.goal` 持有 brief、plan、facts、waiting conditions；
- `GoalStore` 管锁与 revision；`GoalSupervisor` 修复持久化副作用；
- 监控源、采样、分析、重试、唤醒分离；
- Pause 是持久控制意图，不是内存标志。

对我们：Mission 的「目标」和「监控」应该是一等对象；暂停/恢复要落盘，不能只靠 UI 状态。

### 4.6 分层工作区 + 语义记忆

- 项目目录 / Task 存储 / 应用资源根分离；
- 工作文件、候选产物、决策、未完成事项共享；
- 语义记忆记录关键决策与约束，控制上下文注入量。

对我们：BH 的题是「目录 + 契约 + 进度」；CoworkOS 的 workspace 更细（project/task/resource roots），值得借鉴**路径所有权**的设计。

### 4.7 任务状态与完成判定

- Task 状态：queued / running / waiting / succeeded / partial / failed / timed_out / cancelled；
- 完成不是「最后一条 assistant 消息」，而是 `runtime.active=false` + `task.status=completed` + 无 pending coordination/callback；
- 最后一条必须是最终回答，不能是 tool call/截断/错误。

对我们：Report 六态可以借鉴这套「完成判定」；BH 的 `success` 太粗，`incomplete` 太晚。

---

## 5. 和 BH 的需求对照

| BH 需要 | CoworkOS | 结论 |
|---|---|---|
| 开题 / task-topic / progress | 无 | **BH 保留** |
| 我的任务 / jobs.yaml / 一题一续跑 | 无 | **BH 保留** |
| cron / 全局并发 / Pack 锁 | 无（有 Goals/Monitors，但是本地） | **BH 保留调度** |
| Mission 编排 / 委派 / 验收 | Main + Coordinator + Subagent | **强契合** |
| 长程执行 / checkpoint / 恢复 | 有 | **强契合** |
| 人机在环 / 直接改产物 | 共享 artifact + revision CAS | **强契合** |
| 结构化审批 / 授权范围 | 弱（有 HITL，但不是 Mandate） | **BH / DSH 补** |
| 多租户 / 服务化 / 团队 | 无（本地单用户） | **不契合** |
| Pack / Skill 注入 | Skills + Pi extension | 可借鉴，不能直接复用 |
| 控制台 / 可视化 | Web/Electron | 与 BH 控制台重叠 |
| Windows | CLI 仅 macOS/Linux；桌面 macOS | **不契合**（BH 在 Windows） |
| 成熟度 | 很新（2026-11），179★ | **高风险** |

**一句话：Mission 的「运行时」它答得最好；BH 的「控制面」它答不了。**

---

## 6. 和 DSH、openJiuwen 的三方对比

| 维度 | DSH Super-agent | openJiuwen | CoworkOS |
|---|---|---|---|
| 核心问题 | 任务之间怎么协调 | 单任务怎么跑得长/多角色 | 长程 + 人机在环怎么持续 |
| 架构 | Router / Worker / Ticket / Mandate | Inner/Outer Loop + Rails + SwarmFlow | Main / Coordinator / Subagent |
| 治理 | **强**（Attention / Mandate / Eval） | 弱 | 中（HITL、Goal、Pause） |
| 执行 | 弱（单 session） | **强**（SwarmFlow / Runtime） | **强**（checkpoint / inbox / artifacts） |
| 部署 | 无 | **强**（Runtime / K8s / 多租户） | 弱（本地单用户） |
| 技术栈 | DSH / TS | Python + Java | **Node/TS** |
| 许可证 | 开源 | Apache-2.0 | MIT |
| 成熟度 | 原型 | 0.1.x / 0.2.x beta | 极新（2026-11） |
| 对 BH 的价值 | 任务治理语义 | 节点执行能力 | **Mission 运行时架构** |

**组合建议：**
- 治理：DSH 的 Ticket/Mandate/Attention；
- 编排：CoworkOS 的 Main/Coordinator/Subagent + evidence contract；
- 执行：openJiuwen 的 SwarmFlow / Goal Mode（可选）；
- 底座：BH 的题 / job / continue / Pack / 监看。

---

## 7. 三种接法

### 方案 A：只借架构（推荐）

把 CoworkOS 的三层与契约写进 Mission：
- Main = Mission Orchestrator；
- Coordinator = Mission Control（状态机 + Inbox + Checkpoint）；
- Subagent = 节点执行器；
- 委派带 evidence contract；
- 完成判定参考 `runtime.active + task.status + pending`。

**优点**：零依赖、Node/TS 同栈、MIT；**缺点**：执行能力仍用 BH 现有 OpenCode/Pack。

### 方案 B：CoworkOS 当节点执行器（不推荐现在做）

- CLI 仅 macOS/Linux，BH 在 Windows；
- 本地单用户 API，接进 BH 需要跨机/容器；
- 它的 Task/Pi 模型与 BH 题/job 不同，适配层不小。

### 方案 C：用 CoworkOS 替代 BH 控制面（不做）

会丢掉开题、jobs.yaml、一题一续跑、Pack、融融监看，且只能本地单用户。

---

## 8. 风险清单

1. **太新**：2026-11-03 创建，179★，20 fork，5 open issue；代码与论文都是新产物。
2. **本地单用户**：`127.0.0.1`、无远程/多用户；BH 需要团队/服务化。
3. **平台限制**：桌面 macOS only；CLI macOS/Linux；Windows 不支持。
4. **Pi 绑定**：底层是 Pi，不是 OpenCode；BH 的 Pack/题目录不能直接复用。
5. **控制面缺失**：没有 topic/job/continue/mandate；不能替代 BH。
6. **论文许可**：代码 MIT，论文 CC BY-NC-SA；商用代码可以，论文内容不要商用分发。
7. **评估自报**：benchmark 是作者跑的；需要独立复现。
8. **复杂度**：Electron + CLI + Runtime + Applications + Software + GUI，代码量大；只借架构比接代码现实。

---

## 9. 建议：先读代码，再做一个小 Coordinator 原型

**第 1 周：读**
- `src/runtime/coordinator-runtime.ts`
- `src/runtime/run-service.ts`
- `src/runtime/pi-session.ts`
- `src/dashboard/run-service.ts`
- `docs/en/architecture.md`、`docs/task-workspace-layout.md`、`docs/long-term-goals-architecture.md`

**第 2 周：在 BH 里做一个最小 Coordinator 原型**
- `mission.json`：goal、nodes、attempts、checkpoints、inbox；
- `tick()`：只做派工/回收/恢复，不做 UI；
- evidence contract：每个节点必须交 `report + artifacts + status`；
- 跑一个真实节点，验证「进程退出后能恢复」。

**验收**：
- 重启后 Mission 能从 checkpoint 继续；
- 节点报告能回答「做了什么、产物在哪、还有什么不确定」；
- 人不直接改 Mission 状态，只通过 inbox/审批。

---

## 10. 资料来源

- [RUC-NLPIR/CoworkOS](https://github.com/RUC-NLPIR/CoworkOS)（README、MIT、179★）
- [arXiv:2611.03178](https://arxiv.org/abs/2611.03178)（三层架构、evidence contract、12 benchmarks、RSI 33.19→42.95）
- [项目主页](https://coworkos-ai.github.io/) · [在线 demo](https://coworkos-ai.github.io/showcase.html)
- [架构文档](https://github.com/RUC-NLPIR/CoworkOS/blob/main/docs/en/architecture.md)（Task/Run/checkpoint、Goal/Monitor、共享资源）
- [Product API](https://github.com/RUC-NLPIR/CoworkOS/blob/main/docs/product-api.md)（Task/Run/Inbox/Goal/Monitor）
- [CoWork-OS 桌面应用](https://coworkosapp.com/)（另一个同名项目，Bots/Schedules/Approvals）

---

## 11. 一句话收尾

> **CoworkOS 给我们的最大礼物不是代码，是「Main 决策、Coordinator 持有状态、Subagent 只交证据」这条分工。**
> 把它抄进 Mission 的控制面，比接它的桌面应用有价值得多。
