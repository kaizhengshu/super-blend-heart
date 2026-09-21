# 并发 Agent 工作流需要成果收口

- 收录：2026-09-07（W37）
- 标签：#seed #多Agent #编排 #成果收口
- 相关来源：[[knowledge/sources/article-openai-research-acceleration]] · [[knowledge/sources/article-anthropic-fable-5-1]]
- 相关提案：[[base-proposals/P-05-多Agent成果工厂]] · [[base-proposals/P-07-长周期Agent预算与成果收口]]

## 核心结论

并发 Agent 数量增长后，真正的瓶颈会转移到任务分解、结果去重、验证和责任收口。[来源: article-openai-research-acceleration] 长周期模型的价值也依赖“计划—工具—恢复—更新”闭环，而不是无限延长单个会话。[来源: article-anthropic-fable-5-1] 因此用户界面应优先展示最终成果包、证据和未决项，而非所有中间消息。

## 对 blend-heart 的启示

P-05 的方向成立，但应把“单一成果包”拆成可验证产物、证据索引、冲突/未决项和预算摘要四部分，接入现有 topic-progress 与 run 账本。

## 待办 / 疑问

- 先用研究任务验证四部分成果包是否足够支持交接。
- 对不同风险档任务设定不同的汇聚门槛。

## blend-heart 适配评估

- 结论：建议加入
- 适配位置：运行时 / 观测面
- 价值与代价：减少中间噪音、提高复用和审计；代价是总控与验证步骤增加。
- 下一步：P-05 与 P-07 合并试验，成熟后再转 spec。

延伸：[[knowledge/notes/从可观测到可恢复的Agent控制面]] 将成果收口前的运行状态变成可观测、可中止的事实。
