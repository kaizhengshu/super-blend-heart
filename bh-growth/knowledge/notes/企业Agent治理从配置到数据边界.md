# 企业 Agent 治理从配置到数据边界

- 收录：2026-09-07（W37）
- 标签：#seed #治理 #数据边界 #审计
- 相关来源：[[knowledge/sources/article-anthropic-enterprise-frontier-safeguards]] · [[knowledge/sources/article-github-copilot-governance-sep-2026]]
- 相关提案：[[base-proposals/设计预稿-确认点分层]] · [[base-proposals/设计预稿-最小审计契约]]

## 核心结论

企业 Agent 治理正在从“写一段安全提示词”转向可配置的边界：谁能配置默认模型、哪些路径可批准、哪些文件不得进入上下文、日志保留与人审由谁控制。[来源: article-github-copilot-governance-sep-2026] EFS 进一步表明，跨会话检测需要数据，但存储、密钥和人工升级必须由客户掌握。[来源: article-anthropic-enterprise-frontier-safeguards] 

## 对 blend-heart 的启示

治理控制面能力矩阵的 Top 差距仍是确认点分层和最小审计契约；本周证据支持把“输入排除、路径范围、旧决定失效、保留/升级责任”加入预稿验收，而不引入通用权限系统。

## 待办 / 疑问

- 审计摘要是否记录“被排除的输入类别”而非敏感文件名？
- 任务级降档与管理员不可覆盖如何兼容？

## blend-heart 适配评估

- 结论：建议加入
- 适配位置：治理 / 观测面
- 价值与代价：降低敏感上下文泄漏并提升解释性；代价是脱敏和策略继承需要明确。
- 下一步：更新两份治理预稿，待用户确认后转 spec。
