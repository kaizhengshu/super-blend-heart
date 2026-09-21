# P-05 · 多 Agent 成果工厂

- 状态：草稿（待两类任务实证）
- 优先级：P1
- 关联路线图：E-04
- 证据：[[research/github-multi-agent-autonomous-workflows-2026-09]]

## 要解决的问题

用户希望只描述目标并查看最终结果，但当前复杂任务仍依赖人在多个 Agent 之间转述、追进度和判断是否完成。简单增加 Agent 数量会放大成本、上下文污染和同源共识，不能自动提高可靠性。

## 核心方案

定义一个 artifact-first 的薄编排契约，而不是立刻引入重型多 Agent 框架：

1. 总控 Agent 固定持有目标、范围、完成定义、预算和风险等级。
2. 只向正交职责委派：一手证据、反证/风险、隔离执行、独立评审；禁止同提示词投票。
3. 子 Agent 输出结构化 artifact，不把长对话直接灌回主上下文。
4. fan-in 后优先执行 lint、test、schema、引用蕴含等确定性门禁；失败进入有上限的修复循环。
5. 用户默认只看到一个成果包：结论、交付物、验证、未消除风险、blend-heart 适配评估。
6. 外部写入、发布、合并、删除、密钥和高额资源仍按风险等级保留人工批准。

## 首批实证模板

- 研究/学习：planner → 并行一手来源研究 → citation verifier → synthesizer → INGEST。
- 提案/文章：证据整理 → 作者 → 反方审稿 → 规则/lint → 定稿。
- 代码/工具：规格 → 实现 → 独立 review → 测试/安全门 → artifact。

## 进入底座前的验收

- 至少在上述两类不同任务中成功复用，且较单 Agent 明确减少人工转述或漏检。
- 每次运行有 delegation ledger、并发/轮次/时间预算、无进展停止条件。
- 子任务具有隔离的 workspace、memory、权限和输出路径。
- 失败可恢复，外部副作用可审计、可回滚。
- 最终成果包与 `blend_heart_fit` 可机器校验。

## 不做什么

- 不把 LangGraph、CrewAI、CAMEL、DeerFlow 等直接加入底座硬依赖。
- 不用 Agent 多数票替代测试或来源核验。
- 不让长期记忆自动吸收未经确认的结论。
- 不默认自动发布、合并或修改 blend-heart。

## blend-heart 适配评估

```yaml
blend_heart_fit:
  decision: propose
  layer: core + pack/skill contract
  reusable_scope: 跨研究、写作与工程任务的委派、验证和成果收口
  evidence: GitHub 12 个项目的一手调研；尚缺本地跨任务实证
  benefit: 用户只看成果，同时保留可靠性、审计和权限边界
  coupling: 若直接引框架耦合高；薄契约实现耦合低
  security_and_permissions: 分级授权；L3 外部或不可逆动作必须人工批准
  maintenance_owner: bh-growth 先验证，成熟后由 blend-heart 控制面维护
  confidence: medium
  next_action: 在 bh-growth 跑研究与文章两类模板各一次，再决定是否转 design-blend-heart spec
```
