# GitHub 参考方案清单：多智能体编排 + 好用的界面

> 抓取时间：2026-11-22 · star 数为 GitHub API 实时值（会变）
> 说明：UI 评价基于各仓库公开主页/文档/交互形态，**没有逐个本地跑起来**；标「未验证」的地方请以官方为准。
> 目的：给 BH 的 Mission 编排找**可抄的交互**，而不是找一个大平台接进来。

---

## 0. 先给结论

1. **没有「开箱即用、能直接嵌进 BH」的成熟方案。** 这个赛道的项目分两类：一类是自带 runtime 的 Agent 平台（Dify / n8n / Coze / Sim），接进来等于换底座；一类是面向单个 coding agent 的协同看板（Vibe Kanban / Crystal / OpenHands），它们不做通用 DAG。
2. **最值得抄的三个交互**：
   - **Vibe Kanban** —— 任务看板 + 每个任务的多次 agent 尝试 + diff/review，最贴近 BH「数字员工团队」的日常操作面。
   - **Sim / Dify** —— 「画布 + 右侧节点配置抽屉 + 底部运行日志」的三栏布局，是可视化编排的事实标准。
   - **SynergyCodes workflowbuilder** —— 唯一把「DAG + 人工审批 + 持久化执行（Temporal）+ React Flow」凑齐的小而准的参考。
3. **最不该做的**：把 Dify / n8n / Coze Studio 当作 BH 的编排层。它们各自有 agent runtime、状态库、部署模型；BH 的资产是 Pack / Skill / OpenCode 会话 / 题目录，硬接会变成两套世界。
4. **前端注意**：BH 是 Vue 3 + Element Plus。React Flow 生态（Dify/Langflow/Sim 都用）**不能直接用**，对应物是 `@vue-flow/core`；或者继续像 demo 那样自绘 SVG（11 个节点以内完全够）。

---

## 1. 主参考表（按类别）

| 类别 | 仓库 | Stars | 许可 | 栈 | 交互亮点 | 对 BH 的用法 |
|---|---|---|---|---|---|---|
| 编码 agent 协同 | [BloopAI/vibe-kanban](https://github.com/BloopAI/vibe-kanban) | 28.8k | Apache-2.0 | Rust + React | 看板列 + 任务卡片 + 每次尝试的 diff/评审 | **重点抄**：Mission 列表与任务详情 |
| | [stravu/crystal](https://github.com/stravu/crystal)（现 Nimbalyst） | 3.1k | MIT | TypeScript | 多 session 并排 + worktree + 结果对比 | 抄「并行尝试对比」 |
| | [OpenHands/OpenHands](https://github.com/OpenHands/OpenHands) | 94.0k | MIT | TypeScript/Python | 对话 + 工作区（终端/浏览器/文件）+ 轨迹回放 | 抄「单任务执行台」 |
| | [golutra/golutra](https://github.com/golutra/golutra) | 3.9k | 自定义 | Rust | 桌面端统一 Codex/Claude/OpenCode，并行任务编排 | 同题竞品，**看产品形态** |
| | [SeeRay11/OpenFlow](https://github.com/SeeRay11/OpenFlow) | 182 | MIT | TypeScript/SolidJS | 基于 opencode 引擎的多 agent 可视化编排 | 同源，**看它怎么包 opencode** |
| 可视化画布 | [simstudioai/sim](https://github.com/simstudioai/sim) | 30.2k | Apache-2.0 | Next.js | 协作式 agent 画布 + 运行/日志 | **重点抄**：画布三栏布局 |
| | [langgenius/dify](https://github.com/langgenius/dify) | 161.7k | 自定义（Apache+附加） | Python/Next.js | workflow/chatflow + 节点调试 + 运行历史 | 抄「节点面板 + 试跑」 |
| | [coze-dev/coze-studio](https://github.com/coze-dev/coze-studio) | 21.8k | Apache-2.0 | TypeScript/Go | Agent + 工作流 + 插件/知识库一体 | 抄「创建向导」 |
| | [n8n-io/n8n](https://github.com/n8n-io/n8n) | 211.8k | Sustainable Use（非 OSI） | TypeScript | 最成熟画布 + 执行历史 + Wait/Form 人工节点 | 抄「执行详情 + 人工等待」 |
| | [langflow-ai/langflow](https://github.com/langflow-ai/langflow) | 156.8k | MIT | Python/React | React Flow 画布 + Playground | 抄组件化画布 |
| 审批/持久化 | [synergycodes/workflowbuilder](https://github.com/synergycodes/workflowbuilder) | 449 | Apache-2.0 | TypeScript/React Flow | **DAG + HITL 审批 + Temporal + 白标** | **重点抄**：审批节点与表单 |
| | [temporalio/temporal](https://github.com/temporalio/temporal) | 24.5k | MIT | Go | Event History 时间线、可重放、Update 同步确认 | 抄「事件流」心智模型 |
| | [kestra-io/kestra](https://github.com/kestra-io/kestra) | 30.3k | Apache-2.0 | Java | YAML 声明 + 拓扑视图 + 执行详情 | 抄「声明式计划 + 图」 |
| | [windmill-labs/windmill](https://github.com/windmill-labs/windmill) | 18.7k | 自定义/AGPL 类 | Rust | 脚本/流程编辑器 + 运行 + 定时 | 抄「开发者优先的流程页」 |
| Agent 管理台 | [letta-ai/letta](https://github.com/letta-ai/letta) | 25.5k | Apache-2.0 | Python/TS | ADE：agent 列表 + 对话 + 记忆块 + 工具调用 | 抄「装配面板」 |
| | [agno-agi/agno](https://github.com/agno-agi/agno) | 43.3k | Apache-2.0 | Python | AgentOS 控制面：会话/追踪/指标 | 抄「运行观测」 |
| | [cft0808/edict](https://github.com/cft0808/edict) | 17.1k | MIT | Python | 9 agent + 实时看板 + 审计轨迹 | 看「多角色看板」，谨慎参考 |
| 已归档/慎用 | [microsoft/autogen](https://github.com/microsoft/autogen) | 62.0k | CC-BY-4.0 | Python | AutoGen Studio 团队构建器 | **已归档**，只作历史参考 |
| | [FlowiseAI/Flowise](https://github.com/FlowiseAI/Flowise) | 55.6k | 自定义 | TypeScript | 拖拽式 agent 画布 | **已归档** |
| | [abhi1693/openclaw-mission-control](https://github.com/abhi1693/openclaw-mission-control) | 4.1k | MIT | TypeScript | Agent 任务分派看板 | **已归档**，形态可看 |

> 另有两个「非 UI 但同题」的：`Yeachan-Heo/oh-my-claudecode`（41k，Claude Code 团队编排，CLI/插件形态）、`gastownhall/gascity`（1.5k，多 agent coding 的编排 DSL/SDK）。前者看「团队角色怎么切」，后者看「编排怎么写成代码」。

---

## 2. 四类细看

### A. 编码 agent 协同（最贴近 BH 的真实场景）

**Vibe Kanban** — 把「一个 issue → 多次 agent 尝试 → diff 评审 → 合并」做成看板。交互上最值得学的是：**任务卡片直接显示当前是哪个 agent 在跑、跑了多久、失败几次**；点进去是这次尝试的 diff 和终端输出，而不是聊天记录。BH 的 Mission 列表几乎可以照这个骨架做。
坑：它是桌面应用 + 本地 worktree 模型，没有「跨机器/多用户审批」，也没有 DAG。

**Crystal（Nimbalyst）** — 同一任务开多个 session 并排跑，跑完对比结果再选一个合并。BH 的「并行扇出」如果要做「同一子任务多方案对比」，这是最直接的交互参考。
坑：3k star、已改名，产品在演进；只支持 Codex/Claude Code。

**OpenHands** — 单任务的「执行台」：左边对话，右边终端/浏览器/文件，能把整条 trajectory 回放。BH 的「节点详情」如果要展示「这个子任务到底干了什么」，抄它的工作区切换 + 轨迹回放就够了。
坑：它是 agent runtime，不是编排器。

**golutra / OpenFlow** — 两个「同题竞品」。golutra 是桌面端把 Codex/Claude Code/OpenCode 统一起来做并行任务；OpenFlow 直接在 opencode 引擎上做可视化编排。**OpenFlow 尤其值得读源码**：它和 BH 共用 opencode 这个底座，能直接看到「别人怎么把 opencode 的 session 包成节点」。

### B. 可视化编排画布

**Sim** — 目前开源里最像「产品级 agent 画布」的：左侧 block 面板、中间画布、右侧配置、底部运行日志，支持部署和监控。BH 的 Mission 详情页可以按这个三栏骨架做。
坑：30k star 但 issue 300+，迭代快；它是完整平台，不适合当组件用。

**Dify** — 最成熟的「workflow + 调试」体验：画布上直接看每个节点的输入/输出，单节点试跑，运行历史可回放。**BH 最该抄的是「节点级试跑」**——让用户能只重跑一个子任务。
坑：许可证是 Apache 2.0 + 附加条件（多租户/品牌限制），商用要读；Python 后端很重。

**Coze Studio** — 创建向导做得最好：一句话生成 → 表单微调 → 直接试跑。BH 新建 Mission 时可以借这个「先对话、后表单」的节奏，避免一上来就让人画 DAG。
坑：偏向 C 端 bot 场景，工程化能力弱于 Dify。

**n8n** — 画布交互的工业基线：节点执行状态直接画在图上（绿勾/红叉/转圈），执行列表 → 单次执行 → 每个节点的 JSON 输入输出。**BH 的「哪个节点卡住了」直接照这个画**。
坑：Sustainable Use License，不是 OSI 开源；AI agent 只是它的一个节点类型。

**Langflow** — React Flow 的标准用法示范：组件面板 + 画布 + Playground。如果 BH 决定用 `@vue-flow/core`，可以对着它的交互抄。

### C. 审批与持久化底座

**workflowbuilder（SynergyCodes）** — 只有 449 star，但它是**唯一把 BH 需要的东西凑齐的参考**：React Flow 画布 + 审批节点 + 人工任务表单 + Temporal 持久化 + 白标。BH 的「人工闸门」应该照它的形态做：闸门是一个节点，点开是一张表单，通过/驳回都写事件。
坑：是商业公司的参考实现，成熟度未知，别直接当依赖。

**Temporal** — 不用它的服务，也要抄它的两个心智：**Event History（append-only，可重放）** 和 **Update（同步等人确认）**。BH 的 Mission 事件流就该是这两个词的结合。
**Kestra / Windmill** — 声明式（YAML/代码）+ 拓扑视图 + 执行详情。BH 的 `plan.yaml` + 画布正好是这个组合，可以看它们怎么把「声明」和「运行态」放在同一页。

### D. Agent 管理台

**Letta ADE** — agent 列表 + 对话 + 记忆块 + 工具调用检查器。BH 的「装配面板」（Pack/Skill/Agent/Model）可以借它的「左侧列表 + 中间主体 + 右侧配置」布局。
**Agno AgentOS** — 会话/追踪/指标的控制面。BH 已经有自己的 Token 观测，不需要它，但可以看「一次运行的成本怎么摊到每个 agent」。
**edict** — 17k star 的「三省六部制」多 agent 看板，9 个角色 + 审计轨迹。形态有参考价值（多角色 + 看板 + 审计），但项目很新、偏演示，**不要作为架构依据**。

---

## 3. BH 页面具体怎么抄

| BH 页面 | 抄谁 | 具体交互 |
|---|---|---|
| Mission 列表 | Vibe Kanban + Factory 三态 | 「⏳ 等待你处理 / ▶ 进行中 / ✓ 最近完成」三段；卡片上直接显示：当前节点、并行数、已用预算、卡了多久 |
| 新建 Mission | Coze Studio | 先一句话描述目标 → 生成计划草稿 → 表单微调（预算/并行/审批点）→ 确认，不要求用户画图 |
| Mission 详情（画布） | Sim + n8n | 三栏：画布 / 节点抽屉 / 运行日志；节点上直接显示状态与耗时；失败节点红框 + 一键重跑 |
| 节点详情 | Dify + OpenHands | 上半：brief/result/验收；下半：本次 run 的产物、终端、会话链接；支持「只重跑这个节点」 |
| 人工闸门 | workflowbuilder + n8n Wait | 闸门是节点；点开是审批表单（通过/驳回/要求修改 + 意见）；驳回后节点回到可重跑态并带反馈 |
| 运行详情 | Temporal | 事件时间线（append-only）+ 每个事件的输入/输出 JSON + 可回放 |
| 装配面板 | Letta ADE | Pack / Agent / Skill / Model 四个选择器，显示「这个 Pack 适合什么」，而不是一堆 ID |

---

## 4. 三条路线：替代 / 嵌入 / 借鉴

| 路线 | 候选 | 代价 | 结论 |
|---|---|---|---|
| **替代** BH 编排层 | Temporal / Kestra / Windmill | 引入第二套状态库、部署、权限；BH 的 run/session 模型要重写 | **不做**。BH 的规模不需要，离线分发也扛不住 |
| **嵌入** 可视化 | Dify / Sim / n8n 的画布 | 它们是完整平台，抽不出组件；许可证也有坑 | **不做**。最多借 `@vue-flow/core` 这类底层库 |
| **借鉴** 交互 | Vibe Kanban / Sim / Dify / workflowbuilder / Temporal | 只花设计时间 | **推荐**。这也是本清单的主要价值 |

一句话：**抄交互，不抄架构；借组件，不借平台。**

---

## 5. 前端选型建议（BH 是 Vue 3 + Element Plus）

- **画布**：优先 `@vue-flow/core`（Vue 3 版 React Flow，Dify/Langflow 那套交互都能复刻）；节点 ≤ 20 时也可以像 demo 一样自绘 SVG，省一个依赖。
- **自动布局**：`dagre`（轻）或 `elkjs`（分层更好看）。别手算坐标。
- **不要用 mermaid 做交互画布**：BH 已经带了 mermaid，但它是静态图，不能拖、不能点、不能显示运行态。它适合放在文档/帮助页。
- **不要引入整个平台**：Dify/n8n/Coze 的包体、许可证、后端模型都会把 BH 拖进另一个世界。
- **状态展示**：Element Plus 的 `Drawer`（节点详情）、`Timeline`（事件流）、`Steps`（阶段）已经够用，不需要新 UI 库。

---

## 6. 许可证与风险

**非标准开源（商用/转售需读条款）**：
- `n8n`：Sustainable Use License（非 OSI）
- `dify`：Apache 2.0 + 附加条件
- `windmill`：自定义 / AGPL 类
- `Flowise`、`AutoGPT`：自定义（Polyform 类）
- `golutra`：NOASSERTION

**已归档**：`microsoft/autogen`、`FlowiseAI/Flowise`、`abhi1693/openclaw-mission-control`。它们仍可看形态，但**不要作为选型依据**。

**star 数陷阱**：`edict`（17k）、`oh-my-claudecode`（41k）、`golutra`（3.9k）都是 2026 年新项目，增长快但成熟度、issue 质量、维护节奏需要单独看。判断标准不是 star，是：最近 3 个月是否有 release、issue 是否有人回、文档是否能跑通。

**小仓库风险**：`workflowbuilder`（449）、`OpenFlow`（182）形态很好但人少，只能当参考，不能当依赖。

---

## 7. 30 秒验收法：怎么判断一个方案的交互好不好

打开它的在线 demo（或截图），只做这 5 个动作，30 秒内能不能完成：

1. 新建一个任务/流程（要不要先画图？）
2. 找到「现在卡在哪、在等谁」
3. 批准/驳回一个等待中的环节
4. 让失败的那一步单独重跑（而不是整体重跑）
5. 回看某一步到底产出了什么

5 个都能在 30 秒内完成 → 交互合格；有 2 个以上要翻三层菜单 → 别抄它。

---

## 8. 链接速查

- 看板/协同：<https://www.vibekanban.com/> · <https://nimbalyst.com/> · <https://openhands.dev/>
- 画布：<https://www.sim.ai/> · <https://dify.ai/> · <https://www.coze.cn/> · <https://n8n.io/> · <https://www.langflow.org/>
- 审批/持久化：<https://www.workflowbuilder.io/> · <https://temporal.io/> · <https://kestra.io/> · <https://windmill.dev/>
- Agent 台：<https://docs.letta.com/> · <https://docs.agno.com/>
- 同题竞品：<https://github.com/golutra/golutra> · <https://github.com/SeeRay11/OpenFlow>

---

## 附：对上一版方案的影响

这份清单不改变 [S-方案讨论稿](./S-方案讨论稿.md) 的结论，但补了三条：

1. **列表优先的判断被验证了**：Vibe Kanban / Factory / OpenHands 都是「任务列表 + 单任务详情」，没有一家把 DAG 当首页。
2. **节点级重跑是刚需**：Dify 的「单节点试跑」、n8n 的「单节点重跑」都做得很重，BH 的 `plan.yaml` 必须支持「只重跑 n 节点」。
3. **审批要像节点，不像弹窗**：workflowbuilder 把审批画在图上，人才知道「现在轮到我了」。BH 的闸门也应该出现在画布上，而不是只发一条通知。
