# M · openJiuwen 研究：它契合的是「执行层」，不是「控制层」

> 2026-11-23 · 基于官网、GitHub/AtomGit、PyPI、Runtime/Studio README 与 arXiv 论文
> 结论先行：**openJiuwen 很适合做 BH Mission 的「节点执行底座」，不适合替代 BH 的「题 / 任务 / 调度 / 续跑」控制面。**

---

## 1. 一句话结论

openJiuwen 解决的是 **「一个复杂任务在单次执行里怎么跑得长、跑得稳、跑得多角色」**；
BH 解决的是 **「一件事怎么开题、怎么排期、怎么续跑、谁来批」**。

两者不在一个轴上，能叠；但叠的位置必须是 **BH 的 workflow 节点内部**，不是 BH 的 scheduler 之上。

---

## 2. 它是什么：四层产品矩阵

```text
┌─────────────────────────────────────────────────────────────┐
│ WorkSwarm / JiuwenSwarm   办公 + 编码 + 集群 + 单 Agent 工作台 │
│                           频道接入（飞书/钉钉/Telegram…）      │
├─────────────────────────────────────────────────────────────┤
│ Agent Studio              低代码可视化编排（Java / FlowGram）  │
│                           工作流画布、提示词调优、技能、发布     │
├─────────────────────────────────────────────────────────────┤
│ Agent Runtime             部署与运行管理（Python / FastAPI）   │
│                           subprocess / Docker / K8s、多租户     │
├─────────────────────────────────────────────────────────────┤
│ Agent Core                SDK + 执行引擎（Python）             │
│                           ReActAgent / WorkflowAgent / Rails  │
└─────────────────────────────────────────────────────────────┘
```

- **核心仓**：`agent-core`（Python SDK）、`agent-runtime`（部署）、`agent-studio`（Java 低代码）、`jiuwenswarm`（多智能体工作台）。
- **许可证**：全部 Apache-2.0。
- **GitHub 快照（2026-11-23）**：core 475★、swarm 8,588★、studio 198★、runtime 19★；AtomGit 上 core 10,513★、runtime 9,168★。官网宣称社区 5 万+ Star，口径包含 AtomGit 与生态仓。
- **成熟度**：Core 0.1.21（2026-11-20），Swarm 0.2.4 beta；迭代很快，open issue 不少（core 458、swarm 2,174、studio 413）。

> 注意口径：GitHub 是镜像，AtomGit 是主站；Star 数不要混着加。

---

## 3. 七个真正有价值的设计

### 3.1 Inner Loop / Outer Loop：把「单步」和「续跑」分开

- **Inner Loop**：模型 ↔ 工具的有界 ReAct 循环，构造上下文、调模型、执行工具、记录观察。
- **Outer Loop**：一轮结束后决定「继续 / 完成 / 阻塞」，并负责异常、重试、恢复。

这正是 BH 的 `run` 与「续跑」之间缺的那层：**任务级继续**不是再写一个 prompt，而是 Outer Loop 的判定。

### 3.2 Rail：把能力做成「有序钩子」

安全、记忆、计划、上下文工程、语义反馈、委派、人工介入，都可以做成 Rail，挂在生命周期钩子上，按优先级执行；还能按 agent 角色做可见性门控。

对 BH 的意义：**Pack / Skill / 策略**不一定要塞进 system prompt，可以做成 Rail，在模型/工具调用边界生效；且不同节点可以有不同的 Rail 集合。

### 3.3 Swarm Flow：Mission DAG 的现成算子

论文给出的算子几乎就是 Mission 需要的控制原语：

| 算子 | 作用 | 对应 Mission 需求 |
|---|---|---|
| `budget()` | 剩余预算暴露给下游 | Mission 预算 |
| `parallel()` | 并行分支 + 汇合 | fan-out / join |
| `compact()` | 过滤空/无效结果 | 结果清洗 |
| `pipeline()` | 中间结果流式传递 | 节点间流 |
| `agent_session()` | 跨阶段保持有状态会话 | 长任务上下文 |
| `human()` / `human_session()` | 人工介入/审批 | Attention |
| `return` | 终止并返回 | 收口 |

JiuwenSwarm 的 Swarmflow 还明确支持 **HITL、团队 token 预算、`/swarmflows` 运行树监控、渐进式工具暴露、AgentGroup 专家 worker**。

> 这是 openJiuwen 最契合我们的部分：**它已经把 Mission 的执行语义做出来了**，包括预算、并行、人工节点。

### 3.4 Goal Mode：验收约束的停止

Goal Mode 维护显式目标，判定 `continue / complete / blocked`，把「语义完成」和「硬上限（轮次/时间/资源）」分开。

对 BH 的意义：可以替代/增强 `incomplete`、`supervisor_exhausted` 这类「跑完了但不算完」的状态；但也会和融融监看冲突，需要二选一。

### 3.5 上下文管理：长任务的生存能力

渐进压缩、结构感知裁剪（diff/log/table）、死循环折叠、大产物外置 + 按需检索、KV cache 复用。

对 BH 的意义：BH 的长 workflow（迁移、故障、白皮书）经常死在上下文爆炸；这层是实打实的上限提升。

### 3.6 LSP 被动反馈 + 自反思

- LSP 诊断过滤后注入后续执行，形成语义闭环；
- 完成轨迹蒸馏成可复用经验，跨任务复用。

对 BH 的意义：编码类节点可以从「跑完测试」升级为「语义正确」；复盘可以沉淀为模板/技能候选。

### 3.7 Runtime：把 Agent 当服务部署

- REST 管理面：deploy / list / delete / health；
- 运行面：`/query`、`/reset_conversation`；
- 策略：subprocess / Docker / K8s；
- 多租户：`user_id` / `space_id` 注入；
- 存储：SQLite / MySQL / GaussDB / openGauss。

对 BH 的意义：如果 Mission 节点要独立部署、隔离、扩缩容，Runtime 是现成的；但也会和 BH 的 scheduler/console 形成第二个控制面。

---

## 4. 和 BH 的需求对照

| BH 需要 | openJiuwen 能否直接给 | 结论 |
|---|---|---|
| 开题 / task-topic / topic-progress | 没有 | **BH 保留** |
| 我的任务 / jobs.yaml / 一题一续跑 | 没有 | **BH 保留** |
| cron / 全局并发 / Pack 锁 / 题锁 | 有自己的 Scheduled Tasks，但不接 BH | **BH 保留调度** |
| Mission DAG / 并行 / 预算 / 人工节点 | SwarmFlow 算子齐全 | **强契合** |
| 长任务上下文 / 语义反馈 | Context Management + LSP | **强契合** |
| 验收 / 停止 | Goal Mode | **契合，但与监看二选一** |
| Pack / Skill 注入 | Rail + Skill Hub + 渐进工具暴露 | **可借鉴/可复用** |
| 多角色协作 | Agent Teams / Cluster Mode | **契合** |
| 部署 / 多租户 / K8s | Runtime | **可选** |
| 控制台 / 可视化编排 | Studio（FlowGram） | **与 BH 控制台重叠** |
| 频道接入 | WorkSwarm 支持飞书/钉钉/Telegram 等 | **与 BH 通知重叠** |
| 可观测 | 运行树 / tracing | 需与 BH run log 对齐 |
| 续跑语义 | 有状态恢复，但不是 BH 的 continue job | **需适配** |

**一句话：控制面（题/任务/调度/续跑/审批）BH 已经更强；执行面（长任务/多角色/上下文/验收）openJiuwen 更强。**

---

## 5. 和 DSH Super-agent 的分工

| 层 | DSH Super-agent | openJiuwen | BH |
|---|---|---|---|
| 任务治理 | Ticket / Mandate / Attention / Eval | 无 | Topic / Job / Continue |
| 任务编排 | Router / Worker / Thread | Swarm Flow / Agent Teams | 无（Mission 待补） |
| 单节点执行 | Worker session | Inner/Outer Loop + Rails | OpenCode + Pack |
| 长任务适应 | 弱 | Goal Mode / Context / LSP | 弱 |
| 部署 | 无 | Runtime | console-api / scheduler |
| 入口 | Source / Channel | WorkSwarm 频道 | cron / 控制台 |

**结论：**
- DSH 补的是「任务之间」；
- openJiuwen 补的是「任务之内」；
- BH 补的是「题与排期」。

三者可以叠成：**BH 控制面 → Mission（DSH 语义）→ openJiuwen 节点执行**。

---

## 6. 三种接法，按风险从低到高

### 方案 A：只借设计，不接代码（最低风险）

把 SwarmFlow 的算子语义、Goal Mode、Rail 写进 Mission 的设计：
- `parallel/join`、`budget`、`human`、`pipeline`、`compact` 作为 Mission 节点类型；
- 用 Goal Mode 的思路定义节点的 acceptance；
- 用 Rail 的思路定义 Pack 注入点。

**优点**：零集成风险；**缺点**：执行能力还是 BH 现有 OpenCode。

### 方案 B：把 openJiuwen 当「节点执行器」（推荐先做）

```text
BH Job (workflow)
  → Mission node
    → HTTP adapter
      → openJiuwen Runtime /query
        → ReActAgent 或 SwarmFlow
      ← 结果 / 日志 / token
  → BH run 记录 + topic-progress 回写
```

- BH 保留题、job、cron、续跑、审批；
- openJiuwen 只负责「这个节点怎么跑」；
- 一个节点一个 agent 调用，不共享 openJiuwen 的调度；
- 先选一个真实研发节点做 A/B。

**风险**：Python 服务 + HTTP 适配 + 结果格式对齐；但不动控制面。

### 方案 C：把 Mission 整体交给 SwarmFlow（高收益、高改造）

```text
BH Mission job（一次 tick）
  → SwarmFlow 脚本（DAG + budget + human + parallel）
    → 多个 agent 节点
  ← Mission report
```

- BH 只保留「Mission job + 题 + 审批」；
- openJiuwen 负责 DAG 执行、预算、人工节点；
- 需要把 SwarmFlow 的 human 节点接回 BH Attention，把结果写回 Mission 状态。

**风险**：Mission 状态、审批、重试都要跨系统；SwarmFlow 是 Python 脚本，不是可视化 JSON；Studio 的画布是另一套表示。

### 方案 D：用 WorkSwarm 替代 BH 控制台（不建议）

会同时丢掉 BH 的题契约、续跑语义、任务分类、jobs.yaml、融融监看，且形成第二套控制面。

---

## 7. 真正的风险清单

1. **双控制面**：Runtime 有自己的 deploy/health/多租户；BH 有 scheduler/console。两个都在写状态，必然打架。
2. **两套调度**：JiuwenSwarm 有 Scheduled Tasks；BH 有 jobs.yaml。不要让两边都能定时。
3. **Python/Java 栈**：Core/Runtime 是 Python，Studio 是 Java；BH 是 Node/OpenCode。集成不是加个依赖，是加一个服务。
4. **成熟度**：0.1.x / 0.2.x beta，open issue 多；不适合直接压 BH 的主链路。
5. **语义重叠**：Goal Mode vs 融融监看；Rail vs Pack；Studio vs BH 控制台；WorkSwarm 频道 vs BH 通知。
6. **数据与合规**：Apache-2.0 可商用，但华为生态/CLA；金融级宣传不等于我们的合规评估。
7. **任务模型不匹配**：openJiuwen 没有 topic/job/continue；BH 没有 Inner/Outer/Rail。适配层是真实工作量。
8. **可观测对齐**：运行树/tracing 与 BH run.log/token meter 需要统一 correlation id。

---

## 8. 建议：先做一个 2 周 spike

**目标**：验证「openJiuwen 节点执行」是否真的比 OpenCode + Pack 更好，而不是先接整套。

| 阶段 | 做什么 | 验收 |
|---|---|---|
| 1 天 | 安装 Core，跑 ReActAgent / WorkflowAgent | 能跑通一个最小任务 |
| 2 天 | 用 Runtime 部署一个 agent，调 `/query` | 能拿到流式结果与日志 |
| 3 天 | 写 BH → Runtime 的节点适配器 | BH run 能记录 openJiuwen 结果 |
| 1 周 | 选一个真实研发节点（bug 修复/迁移设计）A/B | 成功率、token、墙钟、人工介入 |
| 决策 | 是否进入方案 B/C | 至少一项显著优于现状，且不产生双控制面 |

**判断标准**：
- 若只是「更贵但没更好」→ 回到方案 A，只借设计。
- 若节点执行明显更强 → 方案 B，先接一个节点。
- 只有当 Mission 编排本身成为瓶颈 → 才考虑方案 C。

---

## 9. 资料来源

- [openJiuwen 官网](https://www.openjiuwen.com/)（产品矩阵、WorkSwarm、Coordination Engineering）
- [openJiuwen GitHub Org](https://github.com/openJiuwen-ai)
- [agent-core README / PyPI](https://pypi.org/project/openjiuwen/)（ReActAgent、WorkflowAgent、异步图执行、状态恢复、多工作流、提示词优化、可观测）
- [agent-runtime README](https://github.com/openJiuwen-ai/agent-runtime)（部署、subprocess/Docker/K8s、多租户、REST）
- [agent-studio README](https://github.com/openJiuwen-ai/agent-studio)（低代码、FlowGram、提示词、技能、发布）
- [jiuwenswarm README](https://github.com/openjiuwen-ai/jiuwenswarm)（Cluster/Agent 模式、Swarmflow、HITL、预算、频道、权限、记忆）
- [arXiv 2608.27969](https://arxiv.org/abs/2608.27969)（Inner/Outer Loop、Rail、Swarm Flow、Goal Mode、Context Management、LSP、Self-Reflection；SWE-bench 82.6、Terminal-Bench 87.19）
- [华为企业业务：什么是 openJiuwen](https://e.huawei.com/cn/knowledge/2026/industries/finance/what-is-openjiuwen)（金融级开源智能体平台定位）

---

## 10. 一句话收尾

> **openJiuwen 值得我们认真借的，不是它的控制台，而是它的「执行语义」：Outer Loop、Rail、Swarm Flow、Goal Mode。**
> 把它放在 BH 的节点里，是补能力；把它放在 BH 的调度之上，是打架。
