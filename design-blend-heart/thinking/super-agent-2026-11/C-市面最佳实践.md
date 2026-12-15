# C — 市面最佳实践：super agent / 多智能体编排（2025–2026）

> 调研目的：为 blend-heart（BH，OpenCode 之上的企业级 AI 开发底座，已有定时任务 / 任务模板 / Pack / Skill 体系）判断是否引入「超级智能体统筹 + 子任务 DAG + 人工审批 + 可视化」。
> 调研方法：优先一手来源（官方文档、工程博客、arXiv）。抓取失败的官方页会显式标注「抓取失败」，并用二手报道交叉核对后标注「二手」。
> 时间：2026-11。所有事实陈述均附链接；无链接的判断标注为「分析判断」。

---

## 1) 一页结论

### 行业共识（7 条）

1. **编排原语只有三类，生产系统几乎都选第三类**：①代码写死的 DAG/workflow；②LLM 自己决定流向（handoff / agents-as-tools）；③**代码给骨架 + LLM 填子任务**。Anthropic 明确区分「workflow＝预定义代码路径」与「agent＝LLM 自主决定路径」，并建议只在简单方案不够时才升级到 ②③（[building-effective-agents](https://www.anthropic.com/engineering/building-effective-agents)）；OpenAI Agents SDK 把三种编排方式并列，指出「代码编排更确定、可预测」[multi_agent](https://openai.github.io/openai-agents-python/multi_agent/)。
2. **多 agent 的收益主要来自「并行 + token 预算」，不是「分工更聪明」**。Anthropic 内部评测里 orchestrator-worker 比单 agent Opus 高 90.2%，但同一份分析指出 BrowseComp 上 **80% 的性能方差由 token 用量解释**；代价是 agent 比 chat 多约 4× token、多 agent 系统约 15× token（[multi-agent-research-system](https://www.anthropic.com/engineering/multi-agent-research-system)）。结论：只在「任务价值足够高 + 天然可并行 + 信息超出单窗口」时成立。
3. **上下文隔离是双刃剑，必须显式设计「共享什么」**。subagent 省下主上下文，但会丢失共享决策：每个 subagent 只看到任务摘要，看不到父会话历史（[Claude Code sub-agents](https://code.claude.com/docs/en/sub-agents)）。Cognition 因此主张「共享完整 trace，而不只是单条消息」，否则并行子任务会基于互相冲突的隐含假设产出不兼容结果（[don't build multi-agents](https://cognition.com/blog/dont-build-multi-agents)）。
4. **人工审批必须是可中断、可持久化、可恢复的一等状态**，而不是聊天里问一句。业界已收敛到同一形状：LangGraph `interrupt()` + checkpointer + `thread_id`（[interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)）、OpenAI `needs_approval` + `RunState` 序列化后恢复（[human-in-the-loop](https://openai.github.io/openai-agents-python/human_in_the_loop/)）、Deep Research「先给研究计划、可改再执行」[help center](https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt)。
5. **长任务必须「事件日志 + 可重放」**：Temporal 用 Event History 重放恢复（[workflow-execution](https://docs.temporal.io/workflow-execution)）；Anthropic 把 session（append-only 事件日志）从 harness 与 sandbox 里解耦，让 harness 变「可抛弃的 cattle」，崩溃后 `wake(sessionId)` 从最后事件续跑（[managed-agents](https://www.anthropic.com/engineering/managed-agents)）。
6. **可视化最终都收敛到同一个形态：任务列表 + 状态 + 「谁在等谁」+ 工件/PR**。Factory 的 Agents 页按 `Waiting on you / Working / Idle` 分组（[workstreams](https://docs.factory.com/workstreams/overview)）；Claude Code agent teams 用共享 task list（pending / in progress / completed + blocked）[agent-teams](https://code.claude.com/docs/en/agent-teams)；Airflow 的 DAG 图与任务状态是十几年验证过的最小充分集（[dags](https://airflow.apache.org/docs/apache-airflow/3.0.0/core-concepts/dags.html)）。
7. **质量闸门用确定性钩子，不靠提示词自律**：Claude Code 用 hooks 在 `TaskCreated` / `TaskCompleted` / `TeammateIdle` 上以 exit code 2 阻止并回注反馈，且可对 hook 设 `onFailure: "block"` 做 fail-closed（[hooks](https://code.claude.com/docs/en/hooks)）；Cursor 用 `APPROVAL_POLICY.md` + 风险阈值决定能否自动批准（[approval-agents](https://cursor.com/docs/approval-agents)）。

### 仍在争议（3 条）

1. **「到底该不该建多 agent」没有共识**。Cognition 直接主张默认排除任何不满足「共享上下文」的架构，优先单线程线性 agent（[cognition](https://cognition.com/blog/dont-build-multi-agents)）；Anthropic、Google ADK、Factory、Cursor 都在生产里做多 agent。**分歧点其实不是并行，而是「跨 agent 上下文能否被共享与压缩」**——Cognition 认为 2025 年还做不到，Anthropic 用「文件系统/工件交接」绕开，靠 orchestrator 汇总（[multi-agent-research-system](https://www.anthropic.com/engineering/multi-agent-research-system)）。
2. **任务依赖该动态生成还是预声明**。LLM 动态分解（orchestrator-workers）灵活但不可审计、易过度分解（Anthropic 早期出现「简单问题 spawn 50 个 subagent」）；预声明 DAG（Airflow/Temporal/ADK 模板）可审计、可重试，但不适应开放任务。主流妥协是「模板骨架 + 动态填肉」，缺公开的量化对比。
3. **审批该放在哪一层**。工具调用层（`needs_approval`、`PreToolUse` hook）粒度细、噪声大；里程碑层（计划审批、PR 评审）信噪比好、但放过的错误更多。OpenAI/Anthropic/Google 三家的 SDK 都同时提供两层，没有定论。

> **综合判断（一句话）**：BH 应当引入「**代码骨架的轻量 DAG + 少量 orchestrator 决策 + 一等审批状态 + 复用现有控制台可视化**」，而不是引入「LLM 全权自治的超级智能体」。

---

## 2) 对象逐个分析

### 2.1 xAI / Grok

#### (1) Grok 4 Heavy：并行多 agent 推理

- **设计**：Grok 4（2025-07-09 发布）有两个版本，标准版做单 agent 任务，**Heavy 版是多 agent 配置**：多个 agent 并行处理同一问题，然后互相比较、挑出最佳答案。Musk 在发布会上把它比作「学习小组（study group）」——各自解题、再对比谁对（二手报道：[OfficeChai](https://officechai.com/miscellaneous/elon-musk-explains-how-grok4-heavy-xais-multi-agent-reasoning-model-works/)、[India Today](https://www.indiatoday.in/technology/news/story/grok-4-ai-launched-elon-musk-says-it-is-smarter-than-graduate-students-in-all-disciplines-2753635-2025-07-10)、[TechTarget](https://www.techtarget.com/ai/news/366627493/XAI-releases-Grok-4-amid-furor-over-antisemitic-comments)）。
- **关键机制**：本质是**投票/集成的 parallelization**（同一任务的多个独立尝试 + 结果比较），而不是 orchestrator 把任务拆成不同子任务再汇总。官方发布稿称 Heavy 在多数基准上饱和、是首个在 Humanity's Last Exam 上过 50% 的模型，USAMO'25 61.9%（[x.ai/news/grok-4](https://x.ai/news/grok-4)；**注：本次调研该域名多次抓取失败，此数据取自该官方页面的检索摘要并经多家二手报道交叉核对**）。
- **代价**：①成本随 agent 数线性上升（Heavy 订阅定价 $300/月，见二手报道）；②只提高「同一问题的答案可靠性」，不提高「任务吞吐」——没有子任务分解，就没有 DAG、没有中间工件、没有可审批的中间态；③**编排细节官方从未公开**（agent 数、聚合规则、是否共享上下文均为黑盒），媒体对「如何编排」的描述基本是发布会口述的转述，属推测。
- **对 BH 的启示**：这是「**提高单点答案质量**」的路线，与 BH 要的「**提高任务吞吐与可审计性**」不是同一目标。BH 若要做，只能把它当作「同一子任务多跑几遍投票」的局部增强，不能当编排骨架。

#### (2) Grok 的 DeepSearch / Agent 模式

- **设计**：DeepSearch 是 Grok 3（2025-02）引入的研究模式——多步迭代搜索 web/X/新闻、交叉引用后综合成带来源的答案；后续产品线演进出「先思考」与「多 agent 并行」等模式选择器（二手：[Suprmind](https://suprmind.ai/hub/grok/grok-features/)、[metagrok](https://metagrok.io/how-to/run-deepsearch-research)）。这与 OpenAI Deep Research 属同一类产品形态：**单线程 agentic 搜索循环**（搜索 → 读 → 判断缺口 → 再搜），而非多 agent 分解。
- **关键机制**：模式选择在**用户侧**（composer 里开 DeepSearch / 选 Heavy），不是 runtime 自动升级；即「编排策略由用户显式选择」。
- **代价**：单线程意味着串行延迟；多步搜索的中间结论不可审批、不可回滚；产品文档对内部编排几乎零披露（xAI 官方文档站 docs.x.ai 与 x.ai/news 在本次调研中均抓取失败）。
- **对 BH 的启示**：**「让用户显式选编排档位」**是个便宜且有效的产品化手段——BH 可在任务模板里加 `mode: fast | deep | swarm`，把成本/质量权衡交给发起人，而不是让 LLM 自己判断该开几个 subagent（后者正是 Anthropic 早期的主要失败模式）。

#### (3) 公开报道里的编排方式：官方事实 vs 媒体推测

| 说法 | 性质 | 依据 |
|---|---|---|
| Heavy 是多 agent、并行、比较结果取优 | 官方确认（发布会 + 发布稿） | [x.ai/news/grok-4](https://x.ai/news/grok-4)（抓取失败）、二手转述 |
| 「像学习小组一样讨论」 | Musk 的口头比喻，非架构描述 | [OfficeChai](https://officechai.com/miscellaneous/elon-musk-explains-how-grok4-heavy-xais-multi-agent-reasoning-model-works/) |
| agent 数量、是否共享上下文、聚合算法、是否 orchestrator-worker | **无官方信息**；媒体多按 Anthropic 的 orchestrator-worker 类比推测 | 分析判断 |
| DeepSearch 的具体循环步数/工具集 | 二手观察（如「10 步上限」） | [Suprmind](https://suprmind.ai/hub/grok/grok-features/) |

**对 BH 的启示**：Grok 是「不可抄的黑盒」。可抄的只有一条产品原则：**多 agent 是定价档位与用户可见选项**，不是隐藏的运行时魔法。

---

### 2.2 Anthropic

#### (4) 多智能体研究系统：orchestrator-worker（lead agent + subagents）

- **设计**：lead agent 分析 query → 制定策略 → 并行 spawn 3–5 个 subagent 分头搜索 → 汇总 → 判断是否还要再派 → 交 CitationAgent 做引用。**subagent = 并行化的上下文窗口**，每个有独立 prompt/工具/轨迹，起到「智能过滤器 + 关注点分离」作用。
- **关键机制**：①lead 把计划写入 Memory，因为超 200k token 会被截断；②**prompt 里内嵌「用力刻度」**：简单事实 1 个 agent/3–10 次工具调用，比较类 2–4 个 subagent，复杂研究 >10 个；③subagent 输出可**直接落文件系统**、只回传轻量引用，避免「传话游戏」造成的信息损耗；④同步执行——lead 等一批 subagent 全部结束才继续。
- **代价**：15× token；**同步等待造成瓶颈**（lead 不能中途 steer subagent，单个慢 subagent 阻塞全局）；错误会复合，「一个步骤失败会让 agent 走向完全不同的轨迹」；对**代码类任务效果差**，因为「真正可并行的子任务比研究少」。
- **对 BH 的启示**：直接可用的两条——**给编排器写死「用力刻度」**（BH 的任务模板里就是天然的落点）、**子任务产物走文件/工件引用而不是塞回主上下文**（BH 的 Pack `output` 目录 + `topic-progress.md` 正好是这个形状）。

#### (5) Claude Code：subagents（隔离上下文 + 可恢复 + 输出扫描）

- **设计**：subagent 是带独立上下文窗口、独立 system prompt、独立工具权限的子会话，由主会话按 `description` 决定何时委派；内置 Explore/Plan（只读）与 general-purpose。
- **关键机制**：①**默认三层嵌套**（`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`）、**默认 20 并发上限**；②跑完可**按 agent ID resume**，transcript 独立持久化在 `~/.claude/projects/{project}/{sessionId}/subagents/agent-{agentId}.jsonl`，主会话压缩不影响它；③后台 subagent 的结果以「完成通知」在后续轮次到达；④**对 subagent 报告做输出扫描**，把它模仿系统标签/审批声明的文本降级为普通文本，并加 header 声明「子 agent 的批准声明无效」。
- **代价**：每个 subagent 从零开始，需重新收集上下文（延迟）；结果回主会话仍会吃上下文；description 总预算 15k token，超了会警告；subagent 内 `cd` 不持久。
- **对 BH 的启示**：BH 已有「工人防递归」与子会话继承父会话 Pack/skill 的机制——**把「并发上限 + 递归深度上限 + 可 resume 的 transcript」显式化**，并抄「子 agent 输出不可作为审批依据」这条安全默认值。这是 BH 做审批体系时最容易被忽略的一条。

#### (6) Claude Code：agent teams + hooks（共享任务表 + 质量闸门）

- **设计**：实验特性。一个 session 当 lead，spawn 多个**独立 Claude Code 实例**当 teammate，各自独立上下文；协调靠 **shared task list**（pending/in progress/completed，任务可依赖其他任务、未完成前显示 blocked）+ **mailbox**（`~/.claude/teams/{team}/inboxes/{agent}.json` 的 JSON 文件）。
- **关键机制**：①任务领取用**文件锁**防并发抢占；②依赖任务完成后**自动解锁下游**；③hooks 做闸门：`TaskCreated` / `TaskCompleted` / `TeammateIdle` 上 exit 2 = 阻止 + 回注反馈；④lead 可让 teammate「先出计划再实现」，但**计划由 lead 或 Claude Code 自动批准，默认不是人审**（要人审必须手动把 teammate 切到 plan 模式）；⑤消息里转述的「批准」一律不算用户批准。
- **代价**：官方自己列的限制最有信息量——**task 状态会滞后**（teammate 忘了标完成，导致下游永久阻塞）、**in-process teammate 无法随 session 恢复**、**一个 session 只能有一个 team、不能嵌套 team、不能换 lead**、**不能在 spawn 时给每个 teammate 设权限模式**、token 成本线性增长、**两个 teammate 改同一文件会互相覆盖**。
- **对 BH 的启示**：这是与 BH 最同构的参照物（同样是「会话 + 任务表 + 文件」）。**BH 若做 DAG，必须自带「状态对账/超时解锁」**——业界现成实现都栽在「任务状态不回写导致依赖死锁」上。

#### (7) Anthropic 的结论：何时该用多 agent、成本与失败模式

- **设计原则**：从最简方案开始，只在「可证明改善结果」时加复杂度；workflow 求可预测、agent 求灵活（[building-effective-agents](https://www.anthropic.com/engineering/building-effective-agents)）。
- **适用判据**（官方原文归纳）：多 agent 擅长「高价值 + 可重度并行 + 信息量超单窗口 + 需对接大量复杂工具」；**不适合「需要所有 agent 共享同一上下文」或「agent 间依赖很多」的领域**，且「LLM agent 目前不擅长实时协调与委派」。
- **运营层结论**：agent 是有状态的、**错误会复合**，必须「durable execution + 确定性重试 + 定期 checkpoint」；要做**全链路 tracing** 才能定位「为什么没找到明显的信息」；部署要用 **rainbow deploy**，因为 agent 可能正跑到一半。
- **对 BH 的启示**：BH 的定时任务天然有「run 记录」，但**缺「中途 checkpoint + 从断点续跑」**；这三条（durable + tracing + 灰度）应作为引入编排的前置条件，而不是事后补。

#### (8) Anthropic Managed Agents：session / harness / sandbox 三分解

- **设计**：把 agent 拆成三个可独立替换的接口——**session**（append-only 事件日志）、**harness**（调模型的循环 + 工具路由）、**sandbox**（跑代码的环境）。此前三者塞在一个容器里，容器一挂 session 就丢（「养宠物」），且 prompt injection 只要说服 Claude 读环境变量就能拿到凭据。
- **关键机制**：①harness 调容器变成普通工具调用 `execute(name, input) → string`，容器死了就报工具错误、重开一个；②harness 也变 cattle：崩了用 `wake(sessionId)` + `getSession(id)` 从最后事件续跑；③**凭据永不进 sandbox**（git token 在初始化时注入 remote、MCP OAuth token 放 vault，经代理调用）；④session 是「上下文窗口之外的上下文对象」，用 `getEvents()` 按位置切片回读。
- **代价**：解耦带来的是**多次网络跳转与状态一致性成本**；作者也称这是「为尚未想到的程序设计接口」的赌注，harness 里的假设会随模型变强而过期（例如「context anxiety」在 Opus 4.5 上消失，为它加的 context reset 变成死代码）。
- **对 BH 的启示**：BH 的「底座 = 会话 + 插件 + 宿主」其实就是 harness，业务仓/工具链就是 sandbox。**把「运行记录」从宿主进程里挪出来做成独立 append-only 日志**，是 BH 支持长任务与审批恢复的最关键一步。

---

### 2.3 OpenAI

#### (9) Agents SDK：handoffs / guardrails / tracing / HITL

- **设计**：两个原语 `Agent`（instructions + tools + handoffs）与 **handoff**（把会话控制权交给另一个 agent）。两种编排：**LLM 决定**（handoff 或 `Agent.as_tool()` 把专家当工具）与 **代码决定**（结构化输出分流、链式、evaluator 循环、`asyncio.gather` 并行）。
- **关键机制**：①`Agent.as_tool()` vs handoff 的分工被写清了——前者「经理保留最终答复权」，后者「专家接管本轮」；②**guardrails 分三层且边界被写死**：input guardrail **只对链上第一个 agent** 生效、output guardrail **只对产出最终输出的 agent** 生效，想要「每次工具调用前后都查」必须用 **tool guardrails**；审批与 guardrail 的顺序可配（默认「先批准、再跑 input guardrail 并立刻执行」，可选 `pre_approval_tool_input_guardrails` 反过来）；input guardrail 有 **parallel（默认，省延迟但可能已烧 token）/ blocking（先跑完再启动 agent，省 token 且避免副作用）** 两种模式（[guardrails](https://openai.github.io/openai-agents-python/guardrails/)）；③**tracing 默认开启**，自动把 run/turn/agent/generation/function/guardrail/handoff 各包成 span，可换 processor 导出到自建后端，且有 `trace_include_sensitive_data` 开关（[tracing](https://openai.github.io/openai-agents-python/tracing/)）；④**HITL 的审批面是 run 级的**：工具用 `needs_approval` 标记，暂停时 `RunResult.interruptions` 里出现 `ToolApprovalItem`（含 agent 名/工具名/参数），`to_state()` 序列化后 `state.approve/reject` 再 resume——**handoff 之后、嵌套 `as_tool()` 内部的审批都冒泡到外层 run**；⑤审批规则**fail-closed**：参数缺失/非法 JSON/含 NaN 时不调用规则函数，一律要求人工；⑥sticky 决定（`always_approve`）会随 `RunState` 持久化，但 shell/apply_patch 的 sticky 决定是**跨 agent 按工具名匹配**的——文档明确警告这会越权。
- **代价**：handoff 会切换活跃 instructions，容易丢上下文；run 级审批面意味着**无法按子 agent 单独授权**；`RunState` 序列化对复杂对象不友好。
- **对 BH 的启示**：**「审批冒泡到顶层 run」这个设计值得直接抄**——BH 的审批天然应该在「任务模板 run」这一层，而不是在某个子会话里。另外两条：**昂贵/有副作用的动作前用 blocking 模式做 guardrail**（先判后跑，省 token 且不会"批了才发现跑错"）；**tracing 要能导出到自建后端**，否则 BH 的审计能力被绑在外部平台上。同时抄它的 fail-closed 与「sticky 审批要按 agent 隔离」的教训。

#### (10) Deep Research 的编排：先出计划、可改、可中断

- **设计**：用户给目标 → **ChatGPT 先给出「研究计划」让用户审阅/修改** → 开始执行 → 用户可实时看进度、**随时中断以调整焦点与可用来源** → 产出带引用的结构化报告。
- **关键机制**：①**审批点在「计划」而不是「每个工具调用」**；②**来源可治理**：可限定站点白名单，或「优先这些站点但仍全网搜索」；连接受权 app 的**只读动作**，不用写动作；③结果页有目录、来源列表、**activity history（研究过程的逐步记录）**；④企业侧用 RBAC 控制谁能用。
- **代价**：耗时数分钟到数十分钟；只在「多步、需综合多来源」时值得用，快速查询反而更慢；计划一旦批准，执行中偏离计划的细节不可逐一审批。
- **对 BH 的启示**：这是**「人工审批 + 进度可视化」性价比最高的形态**：BH 完全可以在 `task-topic` 开题后先产出「执行计划 DAG（草案）」让人确认，再跑；activity history 直接用现有 `topic-progress.md` 的 summary/next 演进即可，不需要新造时间线。

#### (11) Swarm 的教训：教育性框架 → 生产 SDK

- **设计**：Swarm 只有两个原语——`Agent`（instructions + functions）与 **handoff**（函数返回另一个 Agent 即转移）。`client.run()` 是一个五步循环：取 completion → 执行工具 → 必要时切 Agent → 更新 context_variables → 无新调用则返回。**无状态**（不跨调用保存），几乎全在客户端跑。
- **代价/为何被取代**：README 首行自我定位「experimental, educational」，随后明确「**Swarm 已被 OpenAI Agents SDK 取代**，后者是生产级演进，建议所有生产场景迁移」（[swarm](https://github.com/openai/swarm)）。它缺 tracing、缺 guardrails、缺 HITL、缺持久化——**只有「能跑通 demo」的最小闭环**。
- **对 BH 的启示**：Swarm 是「**先做编排骨架、再补治理能力**」这条路的反面教材：一旦用户在生产里跑起来，事后补 tracing/审批/持久化会推倒重来。BH 若引入编排，**审批与运行记录要和编排同时落地**，不要分两期。

---

### 2.4 Google

#### (12) ADK：三种模板 workflow + 图工作流

- **设计**：ADK 把多 agent 组合分成**模板化 workflow agent**（`Sequential`、`Parallel`、`Loop`）与**图工作流（Graph Workflows，2.0 起 GA）**两层；另有人工输入、重试与超时、动态工作流等专门页面（[adk.dev/workflows](https://adk.dev/workflows/)、[graphs/human-input](https://adk.dev/graphs/human-input/)；「重试/超时」页在同目录，见该页导航）。
- **关键机制**：①**顺序/并行/循环是第一等公民**，用现成 agent 类型表达，而不是让 LLM 自己决定循环几次；②图工作流提供**显式路由 + 人工输入节点 + 重试/超时**，即「代码骨架」层；③人工输入既可以是「向用户要一段输入（带 message + payload）」，也可以是**工具确认（approval prompt）**——两层都支持；④ADK 还自带 Web UI / Visual Builder 与可视化调试（见同站 runtime 目录）。
- **代价**：模板 workflow 表达力有限（只能 trio + 自定义），复杂控制流要下沉到图工作流；跨语言的 SDK 一致性、以及「图」与「agent 自主」混用时的语义边界，是使用时的主要复杂度来源。
- **对 BH 的启示**：**ADK 的分层正好对应 BH 的现状**——`Sequential/Parallel/Loop` ≈ BH 的任务模板（固定流程），Graph ≈ BH 未来要加的 DAG。建议 BH **先只做「模板 trio + 显式人工节点」，把任意 DAG 留到有真实需求时**，这是成本最低的路径。

#### (13) A2A 协议：跨 agent 的「任务」抽象

- **设计**：把 agent 间协作标准化为 **Agent Card（能力/端点/鉴权声明）+ Task（有 ID 与生命周期的状态化工作单元）+ Message/Part + Artifact**；远程 agent 对客户端是**不透明黑盒**（内部记忆与工具不外露）。
- **关键机制**：①**Task 有显式状态机**，支持多轮与「需要补充输入」的中断（[key-concepts](https://a2a-protocol.org/latest/topics/key-concepts/)、[specification](https://a2a-protocol.org/latest/specification/) 的 TaskState 节）；②三种交付机制：轮询、SSE 流式、**push notification webhook**（适合超长任务/断连客户端）；③`contextId` 把一串相关 Task 归组；④鉴权走标准 web 安全（OAuth/API key，凭据在 HTTP header，不塞进协议消息）。
- **代价**：A2A 解决的是**跨组织/跨进程互操作**，不解决单进程内的编排效率；黑盒语义意味着**上游无法审计下游的中间步骤**（可观测性只能靠对方暴露的 status/artifact）；协议本体不含审批语义，审批要自己用「input-required」状态 + 业务系统实现。
- **对 BH 的启示**：BH 短期**不需要 A2A**（它假设多个独立 agent 服务互调，BH 是单底座内编排）。但可借用它的两条建模决策：**任务有显式状态机**、**工件（Artifact）与消息分离**。

---

### 2.5 工作流 / 持久化执行

#### (14) Temporal：durable execution 的语义基准

- **设计**：Workflow Execution = 持久、可靠、可扩展的函数执行；状态存在 **Event History**，失败后「从最后记录的事件处继续」，靠 replay 恢复。
- **关键机制**：①**确定性约束**：workflow 代码必须可重放，所以副作用要放进 Activity；②**Commands + Awaitables**：只能阻塞在 SDK 提供的 awaitable 上（定时器、子 workflow、activity 结果、signal 确认）；③**Signals / Queries / Updates** 三种消息——信号是异步写、查询是只读、**Update 是同步可确认的写**（「批准」这种需要回执的动作应该用 Update，而不是 Signal）；④Continue-As-New 支持无限长任务；⑤Web UI + Visibility 提供运行列表与查询。
- **代价**：确定性约束是硬门槛（不能用 `now()`、随机数、非确定性 IO）；Event History 有大小与吞吐限制；整套心智模型对「只是跑个 agent」的团队偏重。
- **对 BH 的启示**：BH 不必上 Temporal，但**必须继承它的三个语义**：①运行状态是事件序列而不是内存对象；②审批回执要「同步可确认」（否则审批人不知道系统收没收到）；③长任务用「续跑新 run + 事件链」而不是无限增长的单个 run。

#### (15) LangGraph：graph state + checkpointer + interrupt（HITL 参考实现）

- **设计**：图由节点/边组成，状态经 checkpointer 持久化，`thread_id` 是「持久游标」；`interrupt()` 在节点内任意位置暂停，`Command(resume=...)` 恢复，恢复值成为 `interrupt()` 的返回值。
- **关键机制**：①**interrupt 是动态的**（可条件触发），与静态断点（`interrupt_before/after`）分开，后者只建议用于调试；②`response_schema` 可给审批表单带 JSON Schema，Studio 能直接渲染成输入表单；③**恢复时节点从头重跑**，因此文档给出硬规则：`interrupt` 不要包在 try/except 里、不要改变 interrupt 调用顺序、**interrupt 之前的副作用必须幂等**、长暂停后要重读外部状态（价格/库存/策略）；④并行分支同时中断时，用「interrupt id → resume value」映射批量恢复。
- **代价**：节点重跑语义容易踩坑（重复写库、重复发通知）；必须用生产级 checkpointer（内存版不能用于生产）；重跑带来的额外 token/时间成本。
- **对 BH 的启示**：**这套规则可以直接写成 BH 的审批节点契约**：审批节点只做「暂停 + 读决定」，副作用放审批之后的独立节点。这是 BH 引入 HITL 最容易省下的一次踩坑。

#### (16) Airflow / Dagster：DAG 语义的工业基线

- **设计**：Airflow 的 DAG 只关心「怎么执行」——任务顺序、**重试次数、超时**、调度、回调；任务依赖用 `>>` / `set_upstream` / `chain` / `cross_downstream` 表达；DAG 图与任务状态是 UI 的核心（[dags](https://airflow.apache.org/docs/apache-airflow/3.0.0/core-concepts/dags.html)）。Dagster 走「asset（数据资产）」中心而非 task 中心，强调资产图、可观测与按资产重跑（[dagster.io](https://dagster.io/)，注：Dagster 现已并入 Prefect）。
- **关键机制**：①**重试与超时是 DAG 的第一等属性**，与任务定义写在一起；②`trigger_rule` 控制下游在何种上游状态下执行（all_success / all_done / one_failed 等）——这是「失败恢复」表达力的关键，业界大多数「agent DAG」实现都缺这一层；③Airflow 有 Sensor 机制等待外部条件，但**审批不是原生一等公民**（分析判断：需要 Sensor/外部系统拼装，且缺少「谁批了、批的什么」的结构化记录）。
- **代价**：Airflow 的 DAG 是「按时间调度的静态图」，不适合运行中改结构；**审批语义要靠外部系统补**；Dagster 的资产模型对「代码/文档类产物」不如对数据表自然。
- **对 BH 的启示**：BH 的 `control/batch/` 已有 jobs/templates/runs/deliveries——这**已经是一个 DAG 运行器的雏形**。缺的正是 Airflow 那三样：**重试策略、trigger_rule 式的下游触发条件、结构化的审批记录**。补这三样比新建一个编排引擎便宜一个数量级。

---

### 2.6 产品侧

#### (17) Manus：context engineering 优先，KV-cache 是首要指标

- **设计**：明确选择「不训模型、赌 context engineering」，让产品与模型进步正交；作者称 **agent 框架被重建了四次**，每次都是因为发现了更好的组织上下文的方式。
- **关键机制**：①**KV-cache 命中率是生产 agent 的第一指标**，直接决定延迟与成本；agent 的输入/输出比约 **100:1**（上下文每步增长、输出只是结构化的函数调用），所以前缀稳定性格外重要；②缓存与未缓存输入价差可达 10×（Claude Sonnet 例：$0.30 vs $3 /MTok）。
- **代价**：为缓存优化会约束 prompt 结构（工具定义不能随意变、历史不能随便裁剪），与「动态裁剪上下文」冲突；重建四次说明这套工程**没有终局答案，必须持续重写**。
- **对 BH 的启示**：BH 的 token-meter 已经做了按任务/模块归因——**再加一列 cache 命中率**，就能把「引入多 agent 是否划算」变成可测量的问题；同时提醒：**多 agent 会摧毁前缀共享**（每个子会话独立前缀），成本涨幅可能超过 Anthropic 报的 15×。

#### (18) Devin / Cognition：单线程可靠性优先，人在环里「接手」

- **设计**：Devin 是「自治软件工程师」，界面是**会话 + 可接管的 Shell / IDE / Browser**三件套；官方给的经验法则是「**你能在三小时内做完的事，Devin 大概率能做**」，并建议**写清完成标准、让任务易于验证、难任务先拆成小步**（[docs.devin.ai](https://docs.devin.ai/get-started/devin-intro)）。
- **关键机制**：①产品形态是「**过程可见 + 随时接手**」——不是黑盒交付，而是让人在任意时刻进入 IDE/浏览器接管；②CLI 到云端的 `/handoff` 让短任务与长任务走不同通道；③Cognition 的工程立场是**单线程线性 agent + 上下文压缩模型**，明确反对「多 agent 自由协作」（[don't build multi-agents](https://cognition.com/blog/dont-build-multi-agents)）。
- **代价**：单线程意味着**没有并行吞吐**，长任务只能靠「压缩历史」续命；压缩本身「很难做对」，甚至需要微调小模型；官方也承认文档可能滞后于产品。
- **对 BH 的启示**：**「可接管」比「全自动」更容易被企业接受**——BH 的可视化第一优先级应是「随时能看到在干什么、能接管/中止」，而不是漂亮的 DAG 图。同时 Cognition 的反方证据值得作为 BH 的**降级方案**：若 DAG 编排收益不成立，退回「单会话 + 可接管 + 定时任务」仍然可用。

#### (19) Factory：Workstreams —— orchestrator + agents + Waiting on you

- **设计**：把大项目交给 **orchestrator**：它把目标拆成若干「area」，每个 area 派一个 agent 并行做，保持协调，最后以 **PR** 形式交回；Agent 页按 **Waiting on you / Working / Idle** 分组，可点开任一 agent 直接对话。
- **关键机制**：①**共享文件夹**：orchestrator 与所有 agent 在「跨机器的同一目录」读写计划、笔记、发现、交付物（BH 的 Pack output 是同一思路）；②**machines 抽象**：orchestrator 与 agent 可跑在云机/托管机/本机，配置（skills/MCP/hooks/AGENTS.md）随机器走；③**autonomy level 被组织策略封顶**；④官方明确「workstream 比单会话耗更多 token，只用于大活」，并提供与 Missions（先规划里程碑再执行）的选型指引。
- **代价**：beta，仅部分套餐可用；协调开销与 token 成本高；「agent 各自开 PR」在评审端会放大负担。
- **对 BH 的启示**：这是**与 BH 目标最接近的产品形态**，三个可直接借用的决定：**共享文件夹作为 agent 间事实来源**、**「Waiting on you」作为审批队列的唯一入口**、**autonomy 由组织策略封顶而非个人设置**。

#### (20) Cursor：Cloud Agents（原 background agents）+ PR 审批策略

- **设计**：agent 跑在**隔离云 VM** 里（克隆仓库、装依赖、密钥、启动命令、网络访问），可**无限并行**且不占用本机；每个 run 产出**工件（截图/视频/日志）**与 merge-ready PR，并可**远程桌面接管**。
- **关键机制**：①**隔离与可复现**：环境用 Dockerfile/snapshot 定义，Builds 预构建；②**hooks 在云端照跑**（`preToolUse`、`beforeShellExecution`、`afterFileEdit`、`subagentStart/Stop`、`stop` 等），把格式化/审计/策略检查带进云；③**PR Routing & Approval**：按 CODEOWNERS/提交历史派评审人，**按风险分数与 `APPROVAL_POLICY.md` 决定能否自动批准**；若 Bugbot/Security 报告了需要人看的问题，**一律不自动批**；且**当 PR 本身修改了审批策略文件时，不许用改后的内容放宽本 PR 的要求**（用 base 分支版本或强制人审）。
- **代价**：环境配置成本高（官方直言「不配环境等于不给工程师电脑」）；自动审批需要成熟的风险打分与策略文件，否则是「自动化橡皮图章」。
- **对 BH 的启示**：**「策略文件随仓库走 + 改策略的 PR 不能自我放宽」** 这条治理设计，几乎是企业内审批体系必须抄的一条——BH 的 Pack/仓库里放 `APPROVAL_POLICY` 类文件，比在控制台里配一堆开关更可审计。

---

### 2.7 失败模式与反方观点

#### (21) MAST：多智能体失败的实证分类

- **设计**：作者构建 MAST-Data（**1600+ 条标注 trace、覆盖 7 个主流 MAS 框架**），先用 150 条 trace + 专家标注（κ=0.88）归纳出 **14 种失败模式、3 大类**：**(i) 系统设计问题、(ii) agent 间失配、(iii) 任务验证**；再用 LLM-as-judge 规模化标注。
- **关键机制/结论**：论文的起点是「尽管热情高涨，MAS 在常用基准上的性能提升往往很小」——即**多 agent 不自动等于更好**；且这些失败「需要更复杂的解决方案」，不是换个 prompt 就能修（[arXiv:2503.13657](https://arxiv.org/abs/2503.13657)）。
- **代价**：分类学给的是「病灶地图」，不是药方；跨框架标注的可迁移性仍需验证。
- **对 BH 的启示**：把 14 种模式做成 **BH 的 review checklist**（尤其在 `TaskCompleted` 闸门上跑一遍），比事后看日志便宜得多。

#### (22) Cognition "Don't Build Multi-Agents"：两条上下文原则

- **设计**：提出两条原则——**Principle 1：共享上下文，且共享完整 agent trace，而不只是单条消息**；**Principle 2：动作携带隐含决策，冲突的决策导致坏结果**。据此主张默认排除不满足这两条的架构，优先单线程线性 agent；上下文超限时用「专门的压缩模型」把历史压成关键决策。
- **关键机制**：Flappy Bird 例子——子任务 1 把背景做成超级马里奥风格、子任务 2 做了只不像样的鸟，最后汇总 agent 被迫收拾两个误解；即使把原始任务复制给 subagent 也不够，因为**多轮对话与工具调用产生的隐含决策无法被完整转述**。
- **代价**：单线程牺牲并行；压缩模型「很难做对」且需要领域投入（Cognition 自己为此微调小模型）；作者也承认理论不完美、需要随领域演进调整。
- **对 BH 的启示**：BH 若做 DAG，**必须给每个子任务注入「上游决策摘要」而不只是「子任务描述」**；并且**同一文件/同一产物的写权限必须唯一**（Claude Code 也把「两个 teammate 改同一文件」列为已知问题）。

#### (23) 成本与错误传播的实证结论（汇总）

- **成本**：agent ≈ 4× chat token，multi-agent ≈ **15×**（Anthropic）；Manus 的输入/输出比 ~100:1，缓存命中率是成本主开关；Claude Code 官方称 agent teams「显著更贵」，并给出「3–5 个 teammate 起步、15 个独立任务用 3 个 teammate」的经验值。
- **错误传播**：Anthropic 明确「agents are stateful and errors compound」，小故障可导致「完全不同的轨迹」；LangGraph 的「节点重跑」语义是重复副作用的结构性来源；Claude Code 承认「task 状态滞后会永久阻塞下游」。
- **收益边界**：Anthropic 明确「多数编码任务可并行部分比研究少」「LLM agent 还不擅长实时协调与委派」——**这是对 BH 最相关的一条负面证据**，因为 BH 的主要负载正是开发任务。

---

## 3) 横向对比表

> 说明：单元格为该对象「最接近的一手事实」，括号内为链接锚点。空白/「—」表示官方未提供该能力，而非实现不了。

| 对象 | 规划方式 | 任务依赖表达 | 并发模型 | 上下文隔离 | 人工审批 | 状态持久化 | 可视化 | 失败恢复 |
|---|---|---|---|---|---|---|---|---|
| **Grok 4 Heavy** | 无显式规划（同一问题多解） | 无（非分解式） | 多 agent 并行 + 结果比较 | 未知（黑盒） | 无（产品层仅模式开关） | 未公开 | 仅答案 | 未公开 |
| **Grok DeepSearch/Agent** | 单线程迭代搜索 | 隐式（步进） | 串行（+ 工具内并行） | 单窗口 | 用户可中断/改焦点（二手） | 会话内 | 过程可见 | 重试搜索 |
| **Anthropic Research** | lead agent 动态规划 + 写 Memory | 隐式（subagent 任务描述） | 3–5 并行，**同步等待** | 独立窗口 + **文件系统交接** | 无（研究场景） | Memory + checkpoint | 生产 tracing | 断点续跑 + 重试 |
| **Claude Code subagents** | 主会话按 description 派活 | 隐式（一次性委派） | 默认 20 并发、3 层嵌套 | 全新隔离窗口 | 权限提示（含后台冒泡） | transcript 独立持久 + 可 resume | `/tasks` + 子 agent 树 | resume / 后台完成通知 |
| **Claude Code agent teams** | lead 拆任务 + plan 模式 | **共享 task list，任务可 depends-on、blocked** | 多独立实例并行，文件锁领取 | 各自独立窗口，靠消息/mailbox | plan 审批 + hooks 闸门 | 任务目录落盘（会话后保留） | agent 面板 + 任务列表 | 有限（状态滞后、不可恢复 teammate） |
| **OpenAI Agents SDK** | LLM 决策 或 代码编排 | 代码里的链/并行/循环 | `asyncio.gather` / 手写 | handoff 切换活跃 agent | **run 级 interruptions + RunState 序列化** | `RunState` 可存可续 | tracing（内置） | 从 RunState 恢复 |
| **OpenAI Deep Research** | **先出计划供审阅修改** | 隐式 | 串行 + 并行搜索 | 单任务窗口 | **计划审批 + 随时中断** | 会话 + activity history | 进度实时 + activity history | 中断后调整重跑 |
| **Google ADK** | 模板（Sequential/Parallel/Loop）+ 图路由 | **显式边**（图工作流） | 模板并行 / 图并行 | 子 agent 隔离 | **人工输入节点 + 工具确认两层** | Session/State + rewind | Web UI / Visual Builder | 重试 + 超时 + resume |
| **A2A** | 无（协议不规定） | 无（Task 间靠 contextId 归组） | 客户端决定 | **黑盒**（对客户端不透明） | 仅 `input-required` 状态的约定 | Task 状态机 + push 通知 | 依赖对端 status/artifact | 由服务端实现 |
| **Temporal** | 代码 | 代码（child workflow / await） | 多 workflow 天然并行 | 无（非 agent 概念） | **Update（同步可确认）** | **Event History 重放** | Web UI + Visibility | 一等公民（重试/续跑/Continue-As-New） |
| **LangGraph** | 代码建图 + LLM 节点 | 显式边 + 条件边 | 图并行分支 | 子图/subagent | **`interrupt()` + `Command(resume)` + 表单 schema** | **checkpointer + thread_id** | Studio（图 + 状态 + 表单） | 从 checkpoint 恢复（注意重跑语义） |
| **Airflow / Dagster** | 代码（DAG / asset 图） | **显式依赖 + trigger_rule** | 调度器并行 | 无 | **非原生**（靠 Sensor/外部） | 元数据库 + 运行历史 | **DAG 图 / 资产图（工业基线）** | **重试/超时/回填** |
| **Manus** | 模型自规划（单线程） | 隐式 | 串行 | 单窗口 + 文件 | 用户可介入（产品层） | 文件系统 + 会话 | 过程可见 | 重试 |
| **Devin** | 用户给目标 + 建议拆小步 | 隐式 | **多任务并行**（多 session） | 每 session 独立 VM | **人可随时接管 IDE/浏览器** | session + snapshot | 会话 + Shell/IDE/Browser | 接手/重跑 |
| **Factory Workstreams** | **orchestrator 拆 area** | 隐式（area 划分） | 多 agent 并行 + 协调 | 各自 session + **共享文件夹** | **Waiting on you 队列** | 云机 + workstream 持续 | Agents 页三态分组 + PR 页 | 重派/继续 |
| **Cursor Cloud Agents** | 计划模式 + 用户 prompt | 隐式 | **无限并行 VM** | 每 agent 独立 VM | **hooks + PR 策略自动批/人审** | VM 快照 + 运行记录 | 工件（截图/视频/日志）+ 远程桌面 | 重跑 + 接管 |

**横向读数（3 条）**

1. **「任务依赖」是分水岭**：真正把依赖做成一等公民的只有 Airflow/Dagster（trigger_rule）、Claude Code agent teams（depends-on + blocked）、ADK 图、LangGraph 条件边、Temporal 的 await/child。**产品型 agent（Grok/Manus/Devin/Cursor/Factory）几乎都不暴露依赖**——它们靠「人分派 + 各自独立 VM」规避依赖问题。
2. **「审批」有两种成熟实现**：可中断的执行状态（LangGraph/OpenAI SDK/ADK）+ 策略文件驱动的自动批准（Cursor）。前者适合「人在环里」，后者适合「规模化后人只处理例外」。BH 两者都需要，但**先做前者**。
3. **「可视化」没有一家做「漂亮 DAG 图」作为主界面**：全是「列表 + 状态 + 谁在等谁 + 工件」。唯一以图为主的是 Airflow/Dagster 这类**静态调度**系统——恰好是 BH 的定时任务最像的那一类。

---

## 4) 失败模式清单（含来源）

| # | 失败模式 | 表现 | 来源 |
|---|---|---|---|
| F1 | **任务边界不清 → 重复劳动** | 两个 subagent 做了同一件事，另一块没人做 | Anthropic：早期 subagent 指令过简导致「一个查 2021 芯片危机、另两个重复查 2025 供应链」（[link](https://www.anthropic.com/engineering/multi-agent-research-system)） |
| F2 | **过度分解** | 简单问题 spawn 50 个 subagent、无限搜不存在的来源、互相用冗余更新干扰 | 同上（"spawning 50 subagents for simple queries"） |
| F3 | **上下文不共享 → 决策冲突** | 并行产物风格/假设不一致，汇总时无法调和 | Cognition P1/P2（[link](https://cognition.com/blog/dont-build-multi-agents)） |
| F4 | **系统设计问题**（MAST 大类 i） | 角色/流程/验证环节缺失，拓扑本身有缺陷 | MAST（[arXiv](https://arxiv.org/abs/2503.13657)） |
| F5 | **agent 间失配**（MAST 大类 ii） | 信息不共享、推理不一致、互相不认账 | 同上 |
| F6 | **任务验证缺失**（MAST 大类 iii） | 没验证就宣告完成；自称「做完了」 | 同上 |
| F7 | **成本失控** | 15× token；agent teams 成本随人数线性增长 | Anthropic（15×）、Claude Code（[agent-teams](https://code.claude.com/docs/en/agent-teams)） |
| F8 | **错误复合 / 不可恢复** | 小故障改变整条轨迹；重启代价高 | Anthropic（"errors compound"） |
| F9 | **同步阻塞** | lead 等一批 subagent 全部返回才能继续，单个慢任务卡死全局 | Anthropic（"Synchronous execution creates bottlenecks"） |
| F10 | **任务状态不回写 → 依赖死锁** | teammate 忘了标完成，下游永久 blocked | Claude Code agent teams limitations |
| F11 | **子 agent 输出被当作指令/批准** | 提示注入经子 agent 报告回流主会话；或跨 agent 转述「已批准」 | Claude Code（output scanning + "no message counts as your approval"）；Managed Agents（凭据隔离） |
| F12 | **过早收敛** | lead 提前宣布团队完工；teammate 遇错即停 | Claude Code troubleshooting（"The lead can stop early too"） |
| F13 | **自动化审批自我放宽** | 改了审批策略的 PR 用新策略给自己放行 | Cursor 反证：policy 变更 PR 不许用改后内容放宽（[link](https://cursor.com/docs/approval-agents)） |
| F14 | **评测方式错配** | 按「是否走了正确步骤」评测多 agent 必然误判 | Anthropic：多 agent 路径不唯一，应做 **end-state evaluation** |
| F15 | **框架抽象反向拖累** | 框架隐藏 prompt/响应，难以调试；「对底层代码的错误假设是常见错误来源」 | Anthropic building-effective-agents |
| F16 | **环境缺失** | agent 能写代码但跑不了测试/连不上服务，等于闭环不了 | Cursor cloud-agent（"not giving your engineers a computer"） |

---

## 5) 给 BH 的 10 条可执行设计原则

1. **先把「单会话长任务」做扎实，再谈多 agent 并行。** ——Anthropic 建议「最简方案优先、只在可证明改善时加复杂度」；Cognition 的反方证据说明单线程 + 可接管已能覆盖大量场景（[building-effective-agents](https://www.anthropic.com/engineering/building-effective-agents)、[cognition](https://cognition.com/blog/dont-build-multi-agents)）。
2. **编排采用「代码骨架 + LLM 填肉」：任务模板给 DAG 骨架，LLM 只决定子任务内容与工具选择。** ——OpenAI 明确指出代码编排「在速度/成本/性能上更确定」；ADK 把 Sequential/Parallel/Loop 做成模板而非让模型决定（[multi_agent](https://openai.github.io/openai-agents-python/multi_agent/)、[adk workflows](https://adk.dev/workflows/)）。
3. **不要新造运行器：把 `control/batch/` 的 jobs/templates/runs/deliveries 升级为 DAG 的持久层，补「重试策略 + 下游触发条件 + 结构化审批记录」三样即可。** ——Airflow 的 DAG 语义证明这三样是工业基线；Temporal 证明状态应是事件序列（[dags](https://airflow.apache.org/docs/apache-airflow/3.0.0/core-concepts/dags.html)、[workflow-execution](https://docs.temporal.io/workflow-execution)）。
4. **审批做成一等状态：一条 run 级 `pending_approval` 记录（payload / 审批人 / 时间 / 决定 / 理由），可跨会话恢复，且冒泡到顶层 run 而不是卡在子会话里。** ——OpenAI 的 run 级 interruptions + `RunState`、LangGraph 的 interrupt+checkpointer、Deep Research 的「计划先审」（[human_in_the_loop](https://openai.github.io/openai-agents-python/human_in_the_loop/)、[interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)、[deep research](https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt)）。
5. **子任务之间用「工件 + 引用」交接，禁止长文本转述；每个子任务必须带「上游决策摘要」。** ——Anthropic 用文件系统绕开「传话游戏」，Cognition 要求共享完整决策、Factory 用共享文件夹（[anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)、[cognition](https://cognition.com/blog/dont-build-multi-agents)、[factory](https://docs.factory.com/workstreams/overview)）。
6. **每个子任务必须有显式输出契约（目标 / 输出格式 / 工具边界 / 完成判据），否则必然重复劳动。** ——Anthropic 的第 2 条 prompting 原则与早期失败案例；Devin 官方也把「写清完成标准、易于验证」列为成功前提（[anthropic](https://www.anthropic.com/engineering/multi-agent-research-system)、[devin](https://docs.devin.ai/get-started/devin-intro)）。
7. **同一文件/同一产物只允许一个执行者写；任务状态必须能被系统对账（超时/心跳解锁下游）。** ——Claude Code 把「两个 teammate 改同一文件」和「task 状态滞后阻塞下游」列为已知问题（[agent-teams](https://code.claude.com/docs/en/agent-teams)）。
8. **保守的上下文安全默认值：子 agent 的输出不能作为审批依据；凭据永不进入执行沙箱。** ——Claude Code 对 subagent 报告做注入扫描并声明其批准无效；Anthropic 把 token 放在 sandbox 之外的 vault/proxy（[sub-agents](https://code.claude.com/docs/en/sub-agents)、[managed-agents](https://www.anthropic.com/engineering/managed-agents)）。
9. **质量闸门用确定性钩子并 fail-closed，不用提示词要求自律。** ——Claude Code 在 `TaskCreated`/`TaskCompleted`/`TeammateIdle` 上用 exit 2 阻断，且可设 `onFailure: "block"`；Cursor 用 `APPROVAL_POLICY.md` + 风险阈值且不许「改策略 PR 自我放宽」（[hooks](https://code.claude.com/docs/en/hooks)、[approval-agents](https://cursor.com/docs/approval-agents)）。
10. **可视化只做一块看板：任务树 + 状态 + 「Waiting on you」+ 工件链接；并给 token-meter 增加 cache 命中率与 subtask 归因。** ——Factory/Cursor/Claude Code 全部收敛到这一形态；Manus 证明 cache 命中率是 agent 成本的第一开关（[factory](https://docs.factory.com/workstreams/overview)、[cursor](https://cursor.com/docs/cloud-agent)、[manus](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)）。

---

## 6) 参考来源

### 一手：官方文档 / 工程博客 / 论文

- xAI 官方发布（**本次调研抓取失败**，仅作事实归属）— [x.ai/news/grok-4](https://x.ai/news/grok-4)
- Anthropic — [How we built our multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
- Anthropic — [Building effective AI agents](https://www.anthropic.com/engineering/building-effective-agents)
- Anthropic — [Scaling Managed Agents with stable interfaces](https://www.anthropic.com/engineering/managed-agents)
- Claude Code — [Create custom subagents](https://code.claude.com/docs/en/sub-agents)
- Claude Code — [Orchestrate teams of Claude Code sessions](https://code.claude.com/docs/en/agent-teams)
- Claude Code — [Hooks reference](https://code.claude.com/docs/en/hooks)
- OpenAI — [Agents SDK: Agent orchestration](https://openai.github.io/openai-agents-python/multi_agent/)
- OpenAI — [Agents SDK: Human-in-the-loop](https://openai.github.io/openai-agents-python/human_in_the_loop/)
- OpenAI — [Agents SDK: Guardrails](https://openai.github.io/openai-agents-python/guardrails/)
- OpenAI — [Agents SDK: Tracing](https://openai.github.io/openai-agents-python/tracing/)
- OpenAI — [Swarm (experimental, replaced by Agents SDK)](https://github.com/openai/swarm)
- OpenAI — [Deep research in ChatGPT（Help Center）](https://help.openai.com/en/articles/10500283-deep-research-in-chatgpt)
- Google — [ADK: Workflows](https://adk.dev/workflows/)
- Google — [ADK: Graph workflows — Human input](https://adk.dev/graphs/human-input/)
- A2A — [Core Concepts](https://a2a-protocol.org/latest/topics/key-concepts/)
- A2A — [Specification](https://a2a-protocol.org/latest/specification/)
- Temporal — [Workflow Execution](https://docs.temporal.io/workflow-execution)
- Temporal — [Workflow message passing: Signals, Queries, Updates](https://docs.temporal.io/encyclopedia/workflow-message-passing)
- LangGraph — [Interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)
- Airflow — [DAGs](https://airflow.apache.org/docs/apache-airflow/3.0.0/core-concepts/dags.html)
- Dagster — [dagster.io](https://dagster.io/)（Dagster 已并入 Prefect，站内公告）
- Manus — [Context Engineering for AI Agents: Lessons from Building Manus](https://manus.im/blog/Context-Engineering-for-AI-Agents-Lessons-from-Building-Manus)
- Cognition — [Don't Build Multi-Agents](https://cognition.com/blog/dont-build-multi-agents)
- Devin — [Introducing Devin](https://docs.devin.ai/get-started/devin-intro)
- Factory — [Workstreams](https://docs.factory.com/workstreams/overview)
- Cursor — [Cloud Agents](https://cursor.com/docs/cloud-agent)
- Cursor — [PR Routing & Approval](https://cursor.com/docs/approval-agents)
- MAST 论文 — [Why Do Multi-Agent LLM Systems Fail? (arXiv:2503.13657)](https://arxiv.org/abs/2503.13657)

### 二手报道（仅用于 xAI 部分的事实交叉核对，已标注）

- [OfficeChai — Elon Musk Explains How Grok4 Heavy Works](https://officechai.com/miscellaneous/elon-musk-explains-how-grok4-heavy-xais-multi-agent-reasoning-model-works/)
- [TechTarget — xAI releases Grok 4](https://www.techtarget.com/ai/news/366627493/XAI-releases-Grok-4-amid-furor-over-antisemitic-comments)
- [India Today — Grok 4 launched](https://www.indiatoday.in/technology/news/story/grok-4-ai-launched-elon-musk-says-it-is-smarter-than-graduate-students-in-all-disciplines-2753635-2025-07-10)
- [Suprmind — Grok Features 2026: DeepSearch / Think / Heavy](https://suprmind.ai/hub/grok/grok-features/)
- [metagrok — How to run DeepSearch](https://metagrok.io/how-to/run-deepsearch-research)

### 本地参照（非外部来源）

- BH 架构快照：[`design-blend-heart/CURRENT.md`](../../CURRENT.md)

---

## 附：证据强度说明（自评）

| 结论 | 强度 | 说明 |
|---|---|---|
| Anthropic 的 90.2% / 15× / 80% 方差 | 强 | 官方工程博客一手数字，但为**内部评测**，不可外部复现 |
| MAST 的 14 模式 / 3 分类 | 强 | 论文摘要直接陈述，κ=0.88 |
| LangGraph / OpenAI / ADK 的审批机制 | 强 | 当前官方文档逐条可查 |
| Claude Code agent teams 的限制清单 | 强 | 官方 limitation 明写，属「厂商自曝」，可信度高于营销材料 |
| Grok Heavy 的编排细节 | 弱 | 官方未披露；本文件只采信「多 agent 并行 + 比较取优」这一层 |
| Airflow「审批非原生」 | 中 | 属分析判断：文档未提供审批原语，但生态里有 Sensor/Provider 方案可拼 |
| 「产品型 agent 普遍不做 DAG」 | 中 | 基于本文件抽样的 6 个产品；可能存在未覆盖的反例 |
