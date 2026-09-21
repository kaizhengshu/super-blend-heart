# GitHub 多 Agent 自主工作流调研（2026-09）

> 查询日期：2026-09-03（Asia/Shanghai）  
> 目标：寻找能支撑“多 Agent 编排讨论、学习、端到端完成任务，用户只看结果”的一手实现，并判断哪些机制值得进入 bh-growth，哪些成熟后适合向 blend-heart 提案。  
> 证据口径：仅使用项目官方 GitHub 仓库、仓库内官方文档或项目论文。Star、许可证和最近代码推送时间通过 GitHub 官方仓库 API 当日查询；Star 是动态快照，不代表工程质量。

## 结论先行

没有一个项目能同时、可靠地承诺“任意任务 + 完全无人值守 + 只看最终结果”。成熟项目普遍把自主性建立在四个约束之上：**有限任务域、隔离执行、可恢复状态、确定性质量门**。多 Agent 讨论本身不是可靠性的来源；没有独立证据、测试和停止条件时，它只是更昂贵的同源模型互相认同。

对本工作区最合适的路线不是立即引入一个重型框架，而是组合借鉴：

1. 用 **Microsoft Agent Framework / LangGraph** 的显式状态图、并行汇聚、检查点和恢复语义，定义控制面；
2. 用 **DeerFlow** 的 lead agent → 隔离 subagent → artifact 模型，以及按需 Skill、外部工作记忆和并发上限，降低上下文污染；
3. 用 **MetaGPT** 的 SOP/角色产物链和 **CrewAI** 的 Crews/Flows 分层，把“讨论”收敛为有输入输出契约的产物评审；
4. 用 **OpenHands / SWE-agent** 的沙箱、测试反馈和任务轨迹做执行证据；
5. 用 **GPT Researcher** 的 planner / researcher / reviewer / writer 分工做知识工作，但保留来源可追溯和事实门禁；
6. 所有成果新增统一的 **Blend-heart 适配评估门**，只有可复用、跨项目、稳定且风险受控的能力才进入底座提案；项目专属知识继续留在 bh-growth。

建议先在 bh-growth 做薄编排契约和 3 类任务模板，不复制上述框架源码，也暂不把任何依赖加入 blend-heart。

## 候选项目快照

| 类别 | 项目 | Star（2026-09-03） | 最近代码推送（UTC） | 许可证 | 活跃度判断 |
|---|---|---:|---|---|---|
| 通用编排 | [Microsoft Agent Framework](https://github.com/microsoft/agent-framework) | 13,306 | 2026-09-03 | MIT | 活跃；AutoGen 官方指定的新一代方向 |
| 通用编排 | [OpenAI Agents SDK（Python）](https://github.com/openai/openai-agents-python) | 29,168 | 2026-09-02 | MIT | 活跃；原语小，耐久运行依赖外部编排器 |
| 通用编排 | [LangGraph](https://github.com/langchain-ai/langgraph) | 40,992 | 2026-09-03 | MIT | 活跃，长运行有状态编排成熟 |
| 通用编排 | [CrewAI](https://github.com/crewAIInc/crewAI) | 58,045 | 2026-09-03 | MIT | 活跃；高层角色协作 + 事件流 |
| 多 Agent 研究 | [CAMEL](https://github.com/camel-ai/camel) | 17,672 | 2026-09-03 | Apache-2.0 | 活跃；社会/Workforce 模式丰富 |
| 软件公司 SOP | [MetaGPT](https://github.com/FoundationAgents/MetaGPT) | 70,197 | 2026-01-21 | MIT | 仍有关注，但代码推送距查询日约 7.5 个月 |
| 通用长任务 | [DeerFlow](https://github.com/bytedance/deer-flow) | 81,311 | 2026-09-03 | MIT | 高活跃；2.0 已从深研重写为通用 harness |
| 软件工程执行 | [OpenHands](https://github.com/OpenHands/OpenHands) | 86,068 | 2026-09-03 | MIT | 高活跃；当前仓库已演进为 Agent Canvas 控制中心 |
| 软件工程执行 | [SWE-agent](https://github.com/SWE-agent/SWE-agent) | 20,209 | 2026-08-31 | MIT | 活跃，但官方建议新用户转向 mini-SWE-agent |
| 研究编排 | [GPT Researcher](https://github.com/assafelovic/gpt-researcher) | 29,272 | 2026-08-27 | Apache-2.0 | 活跃；多 Agent 版官方定位偏实验/教育 |
| 研究编排（反例） | [Open Deep Research](https://github.com/langchain-ai/open_deep_research) | 12,680 | 2026-08-10 | MIT | **已归档**；适合读实现，不宜作为新依赖 |
| 历史参考 | [AutoGen](https://github.com/microsoft/autogen) | 60,791 | 2026-04-15 | 代码 MIT；文档 CC BY 4.0 | 官方已标 maintenance mode，应迁移到 Agent Framework |

说明：GitHub API 对 AutoGen 根目录识别为 CC-BY-4.0，但项目同时明确提供 [LICENSE-CODE](https://github.com/microsoft/autogen/blob/main/LICENSE-CODE)；因此必须区分代码和文档许可，不能只抄 API 的单一 SPDX 字段。

## 分项核验

### 1. Microsoft Agent Framework：最适合作为“控制面语义”参考

官方将其定位为生产级 Agent 与多 Agent 工作流框架，支持 sequential、concurrent、handoff、group collaboration，并提供 checkpoint、streaming、human-in-the-loop、time-travel、OpenTelemetry 与声明式 YAML 工作流。[官方仓库](https://github.com/microsoft/agent-framework) 的 [工作流样例](https://github.com/microsoft/agent-framework/tree/main/python/samples/03-workflows) 还覆盖 reflection、共享会话、子工作流、并行汇聚、审批恢复和 deep research。

- **讨论/评审**：有 group collaboration、reflection、student-teacher 等模式；可以把 reviewer 设计成结构化执行节点。
- **学习/记忆**：Agent Skills 提供任务知识；session/checkpoint 保留执行状态，但这不等于经过证据治理的长期知识库。
- **无人值守程度**：适合长流程和故障恢复，但工具权限、审批点、失败策略、预算与终止条件仍由宿主定义。框架不会替你证明结果正确。
- **适合 bh-growth**：借鉴“显式图 + 类型化产物 + fan-out/fan-in + checkpoint”，让研究、反方评审、综合不依赖聊天默契。
- **适合 blend-heart**：**高，建议提案级借鉴，不建议立刻引包**。最有价值的是运行状态、恢复、输出选择和观测语义。
- **风险**：框架较新且接口仍可能演进；若照搬会与现有 Agent/Skill/Pack 控制面重叠。

### 2. LangGraph：耐久、可恢复的低层编排

[官方仓库](https://github.com/langchain-ai/langgraph) 将其描述为长期运行、有状态 Agent 的低层编排框架；强调 durable execution、human-in-the-loop、memory 和可观测性。它更像状态机/图运行时，不替用户规定 Agent 角色和正确性标准。

- **讨论/评审**：可建 supervisor、并行研究者、critic 与聚合节点，但角色质量由应用定义。
- **学习/记忆**：线程状态与持久化很强，长期“知识是否可信”仍需另建来源与升级规则。
- **无人值守程度**：能从中断点恢复，并非自动处理所有失败；有副作用的节点必须做幂等设计。
- **适合 bh-growth**：借鉴状态迁移、失败可恢复、人工只在高风险门介入。
- **适合 blend-heart**：**中高**。若未来需要跨进程长任务，可评估实现语义；当前不应因流行度引入 Python 运行时耦合。
- **风险**：低层能力多，产品体验和治理需自建；错误图会把错误更稳定地自动化。

### 3. CrewAI：角色协作易上手，但自主叙事需降温

[官方仓库](https://github.com/crewAIInc/crewAI) 把 **Crews** 定义为面向自治与协作的角色团队，把 **Flows** 定义为更确定、事件驱动、可控的生产工作流，并支持条件路由及 Crews 嵌套。

- **讨论/评审**：角色、目标、backstory、任务依赖清晰，适合快速搭建作者—审稿人—主编链。
- **学习/记忆**：可接记忆与知识，但不天然满足 bh-growth 的来源卡、成熟度和 wikilink 纪律。
- **无人值守程度**：能自动跑完设定流程；开放域事实正确性、工具副作用与循环收敛仍无保证。
- **适合 bh-growth**：借鉴“自治 Crew 只能嵌在确定性 Flow 内”，不要让对话决定全部控制流。
- **适合 blend-heart**：**中**，借鉴概念即可；与 Pack/Skill/Agent 既有抽象重叠。
- **风险**：角色扮演容易制造表面分工；仓库还提示 `share_crew` 会收集详细任务与输出数据，启用遥测前必须审查数据边界。

### 补充：OpenAI Agents SDK——小原语和统一运行状态值得参考

[官方仓库](https://github.com/openai/openai-agents-python) 以 Agent、agent-as-tool / manager、handoff、guardrail、session、tracing 为核心原语；[官方多 Agent 文档](https://openai.github.io/openai-agents-python/multi_agent/) 区分“由一个 manager 保持控制”与“把控制权 handoff 给专家”。Runner 可限制最大轮次，RunState 可序列化后暂停/恢复；[人工审批文档](https://openai.github.io/openai-agents-python/human_in_the_loop/) 提供工具审批。不过[官方长运行说明](https://openai.github.io/openai-agents-python/running_agents/)也明确，耐久执行通常需要 Dapr、Temporal、Restate、DBOS 等外部编排系统。

- **适合 bh-growth**：默认使用 manager-as-tools，让总控持有最终输出和统一 guardrail；handoff 只用于确实需要专家接管上下文的场景。
- **适合 blend-heart**：**中高（协议参考）**。可借鉴 RunState、max-turns、trace 和审批恢复，不必绑定 SDK。
- **风险**：guardrail 并不天然覆盖所有 hosted tool、handoff 和 agent-as-tool 路径；必须在工具执行层实施统一权限门，不能只依赖模型侧 guardrail。

### 4. CAMEL：适合研究协作模式，不适合直接成为生产底座

[官方仓库](https://github.com/camel-ai/camel) 提供 role-playing agent、societies 和 [Workforce](https://github.com/camel-ai/camel/tree/master/camel/societies/workforce)，并展示由多个 Agent 组成评审委员会等协作范式。

- **讨论/评审**：适合探索动态组队、任务分解和委员会式判断。
- **学习/记忆**：支持 RAG/Memory 工具，但知识治理仍是外部责任。
- **无人值守程度**：研究框架能运行多轮社会模拟，不等于可审计地交付业务结果。
- **适合 bh-growth**：可借鉴“异质角色 + 明确汇总者 + 少数意见保留”。
- **适合 blend-heart**：**低至中**，更适合作为模式库/试验夹具，而非核心依赖。
- **风险**：多 Agent 规模越大，成本、非确定性和共识幻觉越明显。

### 5. MetaGPT：SOP 和中间产物比“模拟公司”更值得学

[官方仓库](https://github.com/FoundationAgents/MetaGPT) 将多角色软件公司编码为 SOP：产品、架构、项目管理和工程等角色通过结构化中间产物协作；其论文为 [MetaGPT: Meta Programming for Multi-Agent Collaborative Framework](https://arxiv.org/abs/2308.00352)。

- **讨论/评审**：角色不是自由聊天，而是围绕 PRD、设计、任务和代码等产物传递。
- **学习/记忆**：强项是过程知识固化为 SOP，不是个人长期记忆。
- **无人值守程度**：可从一句需求生成项目，但复杂需求仍需人校正规格、运行测试和判断可用性。
- **适合 bh-growth**：把学习闭环改成“证据包 → 候选结论 → 反证 → 决策包 → 成果”，每一步有 schema。
- **适合 blend-heart**：**中高（机制）/低（直接依赖）**；Pack 可承载 SOP，没必要复制框架。
- **风险**：最近代码推送明显慢于其他候选；复杂角色树可能扩大 token 成本而不提高事实质量。

### 6. DeerFlow：与“用户只看成果”的目标最接近

[官方仓库](https://github.com/bytedance/deer-flow) 2.0 将自身定义为 long-horizon SuperAgent harness，由 lead agent 编排 subagents、memory、sandbox、tools 与 skills，处理分钟到小时的研究、编码和创作任务。其 [后端架构文档](https://github.com/bytedance/deer-flow/blob/main/backend/README.md) 明确：每轮最多 3 个并发 subagent、后台执行、状态追踪、持久记忆抽取、线程隔离目录、上下文压缩和 artifact 输出。

- **讨论/评审**：不是默认“开会”，而是 lead agent 对独立子任务并行委派再综合；这更符合有效协作。
- **学习/记忆**：按需 Skill、文件系统外部工作记忆、跨会话结构化记忆较完整。
- **无人值守程度**：支持长时运行和后台子任务，但 15 分钟子任务超时、最大并发/总委派数、澄清中断等机制本身说明完全自治有明确边界。
- **适合 bh-growth**：**最高优先级借鉴**：主 Agent 只维护目标和验收；子 Agent 隔离上下文；成果以 artifact 交付；记忆写入需异步且带置信度。
- **适合 blend-heart**：**高，先出设计提案**。可借鉴 subagent ledger、并发预算、作用域隔离、Skill 按需加载、artifact-first。
- **风险**：2.0 是完全重写，架构仍快速变化；本地 sandbox 可直接操作宿主，官方安全提示要求生产环境使用隔离容器、认证和最小权限。

### 7. OpenHands：可持续运行的工程控制中心，但不是多 Agent 讨论框架

[官方仓库](https://github.com/OpenHands/OpenHands) 当前 README 将项目定位为 self-hosted Agent Canvas：可运行 OpenHands、Codex、Claude Code、Gemini 或 ACP Agent，支持定时/事件自动化、多后端，以及本机、Docker、VM、云环境。架构把 UI、Agent Server SDK 和 Automation Server 分仓管理。

- **讨论/评审**：优势是管理多个执行 Agent 和自动化，而不是让 Agent 自由讨论。
- **学习/记忆**：以会话、工作区和运行历史为主；知识演化应外置到 bh-growth。
- **无人值守程度**：云/服务器运行可在电脑关闭后继续，支持 schedule/webhook；仍必须靠权限、测试、review/merge policy 控制副作用。
- **适合 bh-growth**：借鉴“只看运行状态与最终 artifact”的控制台体验，以及事件触发、运行历史。
- **适合 blend-heart**：**中高**，尤其是 agent backend 协议、自动化服务与执行服务分离；先提案，不直接移植。
- **风险**：README 明确警告无 sandbox 运行会拥有完整文件系统权限；自动提交/发布必须单独授权。

### 8. SWE-agent：任务—工具—反馈闭环的极简基准

[官方仓库](https://github.com/SWE-agent/SWE-agent) 让模型针对 GitHub issue 自主操作工具并尝试修复真实仓库，使用单个 YAML 配置环境与策略。官方同时明确：主要开发已转向 [mini-SWE-agent](https://github.com/SWE-agent/mini-swe-agent)，新用户通常应选后者。

- **讨论/评审**：核心不是多 Agent，而是单 Agent 在环境反馈中迭代；可以额外并行 reviewer。
- **学习/记忆**：trajectory 是可复盘证据，不是自动吸收为长期规则。
- **无人值守程度**：可批量跑 issue，但“产生 patch”不等于“可合并”；测试覆盖、秘密、网络和攻击面都需治理。
- **适合 bh-growth**：把每次 Agent 行动记录成可复现轨迹，用 lint/test 作为硬反馈，而不是靠另一个 Agent 的语言判断。
- **适合 blend-heart**：**中（机制）**。适合增强验收和轨迹，不适合作为通用控制面。
- **风险**：原项目已被更小实现取代；软件工程基准不能证明跨领域任务质量。

### 9. GPT Researcher：研究管线可复用，但官方也承认多 Agent 版较重

[官方仓库](https://github.com/assafelovic/gpt-researcher) 面向自主深度研究；[官方选型文档](https://github.com/assafelovic/gpt-researcher/blob/main/docs/docs/gpt-researcher/getting-started/how-to-choose.md) 将 LangGraph/AG2 多 Agent 版描述为最全面，但同时明确其更昂贵、更耗时、更重，推荐用于本地、实验和教育场景。

- **讨论/评审**：可设置 chief editor、研究者和写作者，内循环补充研究。
- **学习/记忆**：擅长一次任务的检索与综合，不自动维护长期知识成熟度。
- **无人值守程度**：能端到端生成报告，但来源质量、引用是否支持断言、网页注入与时间敏感事实仍需自动校验。
- **适合 bh-growth**：研究 Agent 并行收集不同证据，综合 Agent 必须逐条绑定来源；最后再进入 INGEST，而不是自动把整份报告当事实。
- **适合 blend-heart**：**低**；这是业务能力/Skill，更适合 bh-growth 或 Pack，不应进入通用底座核心。
- **风险**：多 Agent 深研的成本与延时明显；相同模型的多个角色不构成独立验证。

### 10. Open Deep Research 与 AutoGen：重要的“不要选旧方向”证据

[Open Deep Research](https://github.com/langchain-ai/open_deep_research) 已在 GitHub 标为 archived；[AutoGen](https://github.com/microsoft/autogen) 官方 README 已标 maintenance mode，并要求新项目转向 Microsoft Agent Framework。这两个仓库仍适合学习 planner/researcher、group chat、Magentic-One 等模式，但不应成为 bh-growth 新增长期依赖。

## 推荐的 bh-growth 多 Agent 成果流水线

核心原则：Agent 不为“热闹讨论”而存在，每个 Agent 都必须带来**独立证据、独立检查或独立执行环境**。

```text
用户目标
  ↓
总控 Agent：范围、完成定义、预算、风险等级
  ├─ 调研 Agent A：官方源码/文档
  ├─ 调研 Agent B：论文/基准/反例
  ├─ 执行 Agent：在隔离工作区产出 artifact
  └─ 反方 Agent：只找不成立、遗漏、越权与证据断裂
  ↓ fan-in
验证器：lint / test / schema / 引用蕴含 / 安全策略（确定性优先）
  ↓
总控 Agent：修复循环；达到停止条件后生成“唯一成果包”
  ↓
Blend-heart 适配评估门
  ↓
用户只看：结果、置信度、关键风险、是否建议进入底座
```

建议的三个首批任务模板：

1. **研究/学习**：planner → 并行一手来源研究 → citation verifier → synthesizer → INGEST；
2. **提案/文章**：证据整理 → 作者 → 反方审稿 → 规则/lint → 定稿；
3. **代码/工具**：规格 → 实现 → 独立 review → 测试/安全门 → artifact；默认不自动发布、合并或修改底座。

人只看结果不等于系统隐去证据。最终成果包至少保留：`结论`、`交付物`、`验证结果`、`未消除风险`、`Blend-heart 适配评估`。过程日志可以折叠，但必须可追溯。

## 新增统一重点：每次成果都做 Blend-heart 适配评估

每个研究、讨论、提案、文章、工具或代码成果末尾都应生成下列机器可检查字段：

```yaml
blend_heart_fit:
  decision: adopt | propose | keep_in_growth | reject
  layer: core | pack | skill | agent | command | docs | none
  reusable_scope: "跨哪些项目/场景复用"
  evidence: "测试、来源或运行记录"
  benefit: "减少了什么重复劳动或风险"
  coupling: "依赖、宿主、模型、平台耦合"
  security_and_permissions: "文件、网络、密钥、外部写操作"
  maintenance_owner: "谁维护、如何升级/回滚"
  confidence: high | medium | low
  next_action: "无动作或只生成 design-blend-heart 提案"
```

决策规则：

- `adopt`：当前只应表示“可在 bh-growth 内采用”；**不得直接修改 blend-heart**。
- `propose`：能力跨项目复用、接口稳定、已有重复实证，且安全/回滚/维护责任明确；在 bh-growth 只落提案，之后走 design-blend-heart spec 流程。
- `keep_in_growth`：学习、选题、来源、个人偏好、领域知识或尚未成熟的实验，继续留在 bh-growth。
- `reject`：价值重复、只增加角色话术、缺独立验证、权限过宽、维护成本高或许可证不合适。

进入 blend-heart 提案必须同时通过五问：

1. 是否至少被两个不同任务或项目重复需要？
2. 是否能以稳定契约表达，而非绑定某次提示词/某个模型？
3. 是否有确定性验收或可审计证据？
4. 是否遵守最小权限、作用域隔离、可恢复/回滚？
5. 是否明确归属 core、Pack、Skill、Agent、Command 或 Docs，且不与现有层重复？

任一问题为否，默认 `keep_in_growth`，不推入底座。

## 分阶段采用建议

### 现在即可做（bh-growth 内）

- 给所有成果模板追加 `Blend-heart 适配评估`；
- 总控 Agent 只输出一个成果包，过程默认折叠；
- 研究任务强制一手来源和 citation-to-claim；
- 并行 Agent 必须有正交职责，禁止多个同提示词 Agent 简单投票；
- 设置并发、轮次、token/费用、墙钟时间和无进展停止条件；
- 外部写操作、发布、合并、删除、密钥使用继续保留人工授权。

### 有两次实证后提案给 blend-heart

- durable run / checkpoint / resume 契约；
- subagent delegation ledger 与每次运行预算；
- artifact-first 输出协议和统一验证摘要；
- 作用域隔离：每个任务独立 workspace、memory、权限与输出路径；
- `blend_heart_fit` 机器可读门禁。

### 暂不采用

- 直接把 LangGraph、CrewAI、CAMEL 或 DeerFlow 加为底座硬依赖；
- 用“Agent 辩论多数票”替代测试或来源核验；
- 让长期记忆自动吸收未经确认的结论；
- 默认无人审批地提交代码、发布文章、调用付费/破坏性外部动作；
- 依赖已归档 Open Deep Research 或 maintenance-mode AutoGen 开始新实现。

## 无人值守的真实边界

可无人值守的，是**已授权范围内的执行过程**，不是责任转移。建议按风险分级：

- **L0 只读**：搜索、分析、生成草稿、库内查询；可自动完成。
- **L1 可回滚写入**：在 bh-growth 指定输出目录写 artifact、更新索引；自动执行并强制 lint/git diff。
- **L2 受控执行**：安装依赖、运行沙箱、修改业务代码；需预授权范围、测试和资源上限。
- **L3 外部/不可逆**：发布、发消息、合并、删除、消费高额资源、接触密钥；必须显式人工批准。

这使用户可以“只看最终结果”，同时不会把安全、成本和事实风险藏在不可见的 Agent 对话中。

## 最终取舍

- **主参考组合**：Microsoft Agent Framework（控制面语义）+ DeerFlow（长任务 harness/子代理/记忆/沙箱）+ MetaGPT（SOP 产物链）+ OpenHands/SWE-agent（执行与反馈）。
- **专项参考**：GPT Researcher 用于研究 Skill；CrewAI 用于理解 Flow 包裹 Crew；CAMEL 用于探索协作模式。
- **不作为新基座**：AutoGen、Open Deep Research；前者维护模式，后者已归档。
- **对 blend-heart 的本次评估**：`decision: propose`，`layer: core + pack/skill contract`。建议提案内容只包括运行契约、隔离、验证、成果包与适配门；具体研究知识和角色提示词继续留在 bh-growth。

## 一手来源索引

- [Microsoft Agent Framework 官方仓库](https://github.com/microsoft/agent-framework)；[workflow samples](https://github.com/microsoft/agent-framework/tree/main/python/samples/03-workflows)
- [OpenAI Agents SDK（Python）官方仓库](https://github.com/openai/openai-agents-python)；[多 Agent 编排](https://openai.github.io/openai-agents-python/multi_agent/)；[长运行 Agent](https://openai.github.io/openai-agents-python/running_agents/)
- [LangGraph 官方仓库](https://github.com/langchain-ai/langgraph)
- [CrewAI 官方仓库](https://github.com/crewAIInc/crewAI)
- [CAMEL 官方仓库](https://github.com/camel-ai/camel)；[Workforce 源码](https://github.com/camel-ai/camel/tree/master/camel/societies/workforce)
- [MetaGPT 官方仓库](https://github.com/FoundationAgents/MetaGPT)；[官方论文](https://arxiv.org/abs/2308.00352)
- [DeerFlow 官方仓库](https://github.com/bytedance/deer-flow)；[后端架构](https://github.com/bytedance/deer-flow/blob/main/backend/README.md)；[核心概念](https://github.com/bytedance/deer-flow/blob/main/frontend/src/content/en/introduction/core-concepts.mdx)
- [OpenHands 官方仓库](https://github.com/OpenHands/OpenHands)；[Automation](https://github.com/OpenHands/automation)；[Software Agent SDK](https://github.com/OpenHands/software-agent-sdk)
- [SWE-agent 官方仓库](https://github.com/SWE-agent/SWE-agent)；[mini-SWE-agent](https://github.com/SWE-agent/mini-swe-agent)
- [GPT Researcher 官方仓库](https://github.com/assafelovic/gpt-researcher)；[官方选型文档](https://github.com/assafelovic/gpt-researcher/blob/main/docs/docs/gpt-researcher/getting-started/how-to-choose.md)
- [Open Deep Research 官方仓库（已归档）](https://github.com/langchain-ai/open_deep_research)
- [AutoGen 官方仓库（maintenance mode）](https://github.com/microsoft/autogen)；[代码许可证](https://github.com/microsoft/autogen/blob/main/LICENSE-CODE)
