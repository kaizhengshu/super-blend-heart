# 来源卡 · OpenAI Agents API

- 类型：文章 / 工具
- 热度（高星佐证）：不适用（官方产品发布）
- URL：https://openai.com/index/introducing-the-agents-api/
- 收录：2026-09-21（W39）
- 标签：#agent #harness #long-running
- 相关笔记：[[knowledge/notes/长周期Agent的成本与验证闭环]]
- 状态：已读

## 一句话定位

OpenAI 在公测中把支撑 Codex 的 harness、子 Agent、工具、托管沙箱和中间产物能力开放给开发者。

## 为什么值得收

它把“长任务如何运行”从模型能力问题外显为执行基础设施问题，印证 bh-growth 对预算、检查点、证据和成果包的关注。[来源：https://openai.com/index/introducing-the-agents-api/]

## 可复用 / 可借鉴点

- 运行上下文、工具与中间产物需要一体化管理。
- 底座应保持宿主无关的收口契约，避免把外部 API 当成唯一执行模型。

## blend-heart 适配评估

- 结论：建议加入
- 适配位置：运行时 / 观测面 / 治理
- 价值与代价：为长任务提供真实生态锚点；代价是需要先验证最小字段，不能直接引入外部依赖。
- 下一步：关联 [[base-proposals/P-07-长周期Agent预算与成果收口]]，先做 bh-growth 小规模实证。
