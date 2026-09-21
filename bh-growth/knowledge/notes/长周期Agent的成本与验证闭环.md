# 长周期 Agent 的成本与验证闭环

- 收录：2026-09-07（W37）
- 标签：#seed #长周期Agent #成本 #验证
- 相关来源：[[knowledge/sources/article-anthropic-fable-5-1]] · [[knowledge/sources/article-openai-research-acceleration]]
- 相关提案：[[base-proposals/P-07-长周期Agent预算与成果收口]]

## 核心结论

长周期 Agent 的工程问题不是把上下文窗口做大，而是把任务拆成可恢复阶段，并为每阶段保留验证证据。[来源: article-anthropic-fable-5-1] 缓存价格下降会降低重复读取成本，但并发与运行时长会同步放大总预算。[来源: article-openai-research-acceleration] 因此预算、并发、checkpoint、验证和最终成果包应作为同一运行契约设计。

## 对 blend-heart 的启示

现有 E-04 多 Agent 成果工厂已有“总控→正交子 Agent→确定性验证→成果包”方向，下一步应补预算/并发上限、阶段状态与失败恢复字段，而不是直接增加更多 Agent。

## 待办 / 疑问

- 在 bh-growth 用 2–4 个并发研究任务验证最小字段集。
- 明确预算超限时是降级、暂停还是转人工。

## blend-heart 适配评估

- 结论：建议加入
- 适配位置：运行时 / 观测面
- 价值与代价：让长任务可控、可复盘、可交接；代价是 run 账本字段与收口逻辑变复杂。
- 下一步：进入 P-07 候选，实证后再转 spec。

延伸：[[knowledge/notes/从可观测到可恢复的Agent控制面]] 给出真实进展、恢复次数与诊断证据的控制面约束。
