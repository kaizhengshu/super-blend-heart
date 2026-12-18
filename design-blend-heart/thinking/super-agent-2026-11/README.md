# 超级智能体 × blend-heart · 调研与讨论包

> 2026-11-22 · **讨论稿，未落地**。目标：判断「任务 A 拆成有依赖的子任务组、由统筹智能体规划分配、带人工审批与可视化」是否该融入 BH，以及怎么融。

## 先看这个

| 顺序 | 文件 | 内容 |
|---|---|---|
| 0 | [R-集成调研报告-2026-11-23.md](./R-集成调研报告-2026-11-23.md) | **合并版结论**（2026-11-23）：代码复核 14 条断言（6 条需修正）、五层架构、文件级集成落点、分期裁决、10 个待拍板 |
| 1 | [S-方案讨论稿.md](./S-方案讨论稿.md) | **主文档**：结论、BH 现状、市面共识、Mission 方案、分期、8 个待拍板问题 |
| 2 | [demo/index.html](./demo/index.html) | 可交互可视化 demo（单文件，双击打开，无依赖） |
| 2a | [architecture.html](./architecture.html) | **单文件架构说明**：四层架构、六个对象、状态机、BH 映射、落地路线 |
| 2c | [superagent-explained.html](./superagent-explained.html) | **图文教学版**：Super-agent 五模块、领域模型、一个 bug 的旅程、授权、边界、自测 |
| 2d | [bh-module-map.html](./bh-module-map.html) | **BH 模块交互图**：开题 / 我的任务 / 加入定时 / 模板 / 分类 / 续跑，以及融合漏项 |
| 2b | [mission-studio/](./mission-studio/) | **可操作编排 DEMO**：阶段泳道画布、7 个 Pack、模拟运行、闸门审批、40 条覆盖矩阵 |
| 3 | [D-GitHub参考方案.md](./D-GitHub参考方案.md) | 市面热门开源方案（含 star/许可/交互亮点）+ BH 该抄哪些页面 |
| 4 | [E-自媒体与博主观点.md](./E-自媒体与博主观点.md) | 热门 agent 博主/技术号的五套总结框架、三个话术陷阱 |
| 5 | [F-模板与自主流程.md](./F-模板与自主流程.md) | 流程模板复用 × agent 自主规划：统一模型、材料清单、治理边界 |
| 6 | [G-DeepSeek-Super-agent对照.md](./G-DeepSeek-Super-agent对照.md) | DeepSeek Super-agent 五模块拆解 + 与 Mission 的切面差异 + 可借/不可借 |
| 7 | [I-Super-agent概念深挖.md](./I-Super-agent概念深挖.md) | 基于官方原型 docs 的领域模型深挖：Mandate/Report/Attention/Eval，及 BH 映射 |
| 8 | [J-BH设计原则.md](./J-BH设计原则.md) | BH 的六个不变量、北极星边界、克制清单与代价（带 file:line） |
| 9 | [K-BH与Super-agent映射.md](./K-BH与Super-agent映射.md) | 逐概念映射、正交性/冲突裁决、Mission over Topics 架构与分期 |
| 9b | [L-调度控制权.md](./L-调度控制权.md) | 代码调度 vs 模型调度 vs 结合：提案-提交、控制权矩阵、自主级别与护栏 |
| 9c | [M-openJiuwen研究.md](./M-openJiuwen研究.md) | openJiuwen 研究：执行语义（Outer Loop / Rail / SwarmFlow / Goal Mode）与 BH 的接法、风险、spike 计划 |
| 9d | [N-CoworkOS研究.md](./N-CoworkOS研究.md) | CoworkOS 研究：Main / Coordinator / Subagent、evidence contract、durable inbox、共享产物与 BH 映射 |
| 9e | [O-最初设想与迭代.md](./O-最初设想与迭代.md) | 最初设想（融融统一调度 5 件事）+ 本次 DEMO 迭代记录与待确认问题 |
| 9f | [P-上下文记录与隔离.md](./P-上下文记录与隔离.md) | 每个大上下文一条记录：窗口/记录/产物分离、记录树、隔离规则、BH 落点 |
| 9g | [Q-兼容与闭环.md](./Q-兼容与闭环.md) | 节点=普通 BH 任务、scheduler tick 全天值守、双向跳转、闭环与兼容契约 |
| 9h | [R-四个决策.md](./R-四个决策.md) | 反向入口、60 秒值守、单跑只记录、按计划关闭：选择与理由 |
| 9i | [S-质疑与反思.md](./S-质疑与反思.md) | Pack 已能管单任务分步，为什么还要超级智能体：边界、反事实与修正 |
| 9j | [T-异常场景全盘检查.md](./T-异常场景全盘检查.md) | 异常分类、全盘矩阵、失败模型、重试/补偿/审批 SLA/关闭/恢复补充设计 |
| 9k | [U-团队模板与一键应用.md](./U-团队模板与一键应用.md) | 线程/流程模板 schema、需求匹配、一键应用、治理、安全边界与边界情况 |
| 9l | [V-模块边界.md](./V-模块边界.md) | 超级 Agent 作为 BH 内部相对独立模块：目录、BhPort、特性开关、模板 git、复用登录 |
| 9m | [W-触发与依赖.md](./W-触发与依赖.md) | 节点不是定时任务：not-before vs cron，触发权在 Mission，BH job 一次性 |
| 10 | [Y-ClaudeCode-workflow设计.md](./Y-ClaudeCode-workflow设计.md) | Claude Code workflow 调研：subagent / skill / agent team / dynamic workflow / hooks 的分层与“计划进代码” |
| 11 | [Z-动态流程编排调研.md](./Z-动态流程编排调研.md) | 动态流程编排引擎调研：OpenWorkflow / Mastra / Temporal / Inngest / trigger.dev，Pack 作为节点执行者的集成方案 |
| 12 | [mission-engine-preview.html](./mission-engine-preview.html) | **自研薄引擎的页面交互预览（单文件）**：步骤/DAG/审批信号/崩溃重放/重试/引擎可换 |
| 13 | [mastra-workflow-preview.html](./mastra-workflow-preview.html) | **Mastra 工作流交互预览（单文件）**：图视图/inputSchema 表单/step-by-step/suspend-resume/time travel/代码对照 |
| 14 | [AA-BH动态流程编排总设计.md](./AA-BH动态流程编排总设计.md) | **定稿总设计**：自研薄引擎/管家 agent/时间窗/跳过/回退/循环/记忆/验收/准入/进出提示词/提问权限/页面/模板/测试计划 |
| 15 | [mission-office-preview.html](./mission-office-preview.html) | **拟人化办公室可视化预览（单文件）**：节点=员工、白天/夜间窗户、📦 产物交接、举手审批、卡点跳过、记忆白板、动效 |
| 16 | [mission-delivery-preview.html](./mission-delivery-preview.html) | **产出聚合可视化预览（单文件）**：KPI/产物卡片/验收矩阵/记忆聚合/Token 聚合/交付报告，读 engine state 同构数据 |
| 17 | [mission-node-ops-preview.html](./mission-node-ops-preview.html) | **节点人工操作预览（单文件）**：聊天（融融管家建议）/变更（审计+回退）/恢复（重试/回退/跳过/催办/失败/转人工/审批），保证流程与产出正确性 |
| 10 | [H-资料获取与登录管理.md](./H-资料获取与登录管理.md) | 登录墙资料怎么查：四条技术路线、本机限制、安全与合规边界 |
| 11 | [C-市面最佳实践.md](./C-市面最佳实践.md) | 23 个对象逐个分析 + 横向对比 + 16 条失败模式 + 27 个一手来源 |
| 12 | [A-BH能力盘点.md](./A-BH能力盘点.md) | BH 任务/跑批/Pack/Skill/审批/控制台的现状与缺口（带 file:line） |
| 13 | [B-已有研究-omo与hermes.md](./B-已有研究-omo与hermes.md) | 仓内已有两份第三方架构研究的提炼（依赖、租约、委派、审批） |
| — | [scripts/fetch-material.mjs](./scripts/fetch-material.mjs) · [refs/](./refs/) | 零依赖资料抓取脚本 + 已抓取的原文快照 |

## 一句话

**能做，但不要做成「一个超级 Agent 会话」**。正确形态是 **Mission（任务组）+ 确定性编排器 + 现有 run 当子任务**；LLM 只负责规划和异常裁决。BH 的原语（Job/Run/题目录/通知/Token/7 个工人 subagent）已经够用，缺的是三样结构性东西：任务之间的边、可恢复的人工闸门、决策事件落盘。

## demo 怎么看

- **▶ 开始**：看编排器按并行上限派发；
- 到**人工闸门**会停住，右侧抽屉可通过/驳回（驳回触发重规划）；
- 点节点看装配（Pack/Agent/Skill/Model）、依赖、产物、run；
- 顶部**单任务对照**切换现状视图；**架构说明**看三层分工。

## 状态

- 只做了调研、方案与 demo，**没有改任何 BH 代码/配置**。
- 待用户就 S 文档 §6 的 8 个问题拍板后，才进入 P0（schema + 只读页）。
