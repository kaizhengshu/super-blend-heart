# 跑批重设计（P8）

> 状态：**Demo 定稿 v1** → [`DEMO-FREEZE-v1.md`](./DEMO-FREEZE-v1.md) · [`bh-console-ia-demo.html`](./bh-console-ia-demo.html)  
> 方案 spec：[`../specs/2026-08-06-控制台与跑批-design.md`](../specs/2026-08-06-控制台与跑批-design.md)  
> 实现计划：[`../plans/2026-08-06-控制台与跑批-plan.md`](../plans/2026-08-06-控制台与跑批-plan.md)  
> 开题：2026-08-06  
> 动机：P8 v1（`batch-jobs.yaml` / `bh-batch*`）已退役；桌面「LLM Scheduler」样例作参考，重做可进底座的方案。

**工作约定：** 先 Demo 定稿 → 再实现；**禁止**用 bh-web/API 反向改 Demo。停用 Demo 须维护者明确声明。

## 目录

| 文件 | 作用 |
|------|------|
| [`00-source-llm-scheduler.md`](./00-source-llm-scheduler.md) | 源样例还原（截图 → 文档） |
| [`01-gap-vs-p8.md`](./01-gap-vs-p8.md) | 样例 vs 已签收 P8 协议 vs 现行底座 |
| [`02-github-benchmark.md`](./02-github-benchmark.md) | 跑批对标（Hermes / OpenCode scheduler / Cronicle…） |
| [`03-console-shell-benchmark.md`](./03-console-shell-benchmark.md) | **控制台大架子**对标（Vben / Pro / Cronicle IA / 模块槽） |
| [`UI-AUDIT-STANDARDS.md`](./UI-AUDIT-STANDARDS.md) | **UI/UX 审核标准** + v3.3 优化记录 |
| [`DEMO-FREEZE-v1.md`](./DEMO-FREEZE-v1.md) | **定稿 v1** · 工作约定（先 Demo 后实现 · 禁止反向同步） |
| [`bh-console-ia-demo.html`](./bh-console-ia-demo.html) | **管理平台 IA Demo · 定稿 v1**（设计真源） |
| [`COPY-REVIEW.md`](./COPY-REVIEW.md) | PM 文案审查 + 开发者走查 R3–R4 |
| [`USAGE-WALKTHROUGH.md`](./USAGE-WALKTHROUGH.md) | 三角色模拟走查 + 缺点 + 优化记录 |
| [`VERIFICATION-PLAN.md`](./VERIFICATION-PLAN.md) | **全量验证计划（长任务）** — 闭环模拟 + 逐页逐按钮 + 底座核对 |
| [`VERIFICATION-RESULTS.md`](./VERIFICATION-RESULTS.md) | **验证结果与签收（2026-08-12 · v49）** |
| [`../specs/2026-08-06-管理平台-design.md`](../specs/2026-08-06-管理平台-design.md) | **管理平台 PM 全量设计** |
| [`../specs/2026-08-06-控制台-题目进度与作业关联-design.md`](../specs/2026-08-06-控制台-题目进度与作业关联-design.md) | **题目进度 ↔ Job 关联**（通用 topic-progress · 子任务勾选） |
| [`DISCUSSION.md`](./DISCUSSION.md) | 设计讨论记录（问答 / 方案取舍） |

## 相关底座记忆

- [`../CURRENT.md`](../CURRENT.md) — P8 v1 已删、批跑待重设计
- [`../specs/2026-07-23-底座架构-需求讨论.md`](../specs/2026-07-23-底座架构-需求讨论.md) §P8 — 协议意图（三层 · 两类作业 · BatchContract）
- [`../specs/2026-07-27-迭代C-P8-gates.md`](../specs/2026-07-27-迭代C-P8-gates.md) — v1 退役说明
- [`../specs/2026-07-27-流程闭环-R3.md`](../specs/2026-07-27-流程闭环-R3.md) — 跑批流程占位

## 升格规则

定稿 spec：[`../specs/2026-08-06-控制台与跑批-design.md`](../specs/2026-08-06-控制台与跑批-design.md)  
本目录保留讨论与对标轨迹；**不要**把设计草稿写进 `blend-heart/`。
