# 交付审计（跨 Pack）

> 治理层结案清单。Pack 内部报告格式可自定，但须能映射到本表。  
> 对应门禁：`delivery_audit`（[`../platform/gates.md`](../platform/gates.md)）。

结案前逐项确认（约 12 项；不追求 75 项 freeze）：

| # | 项 | 通过标准 |
|---|-----|----------|
| 1 | topic 锁定 | 目录名与 `task-topic.md` 的 `topic` 一致（脚本：`bh-topic-check`） |
| 2 | Pack 一致 | `workflow` 与路径/`active_pack` 一致；未中途窜 Pack（`--expect-active`） |
| 3 | 强度档 | `intensity`（若写）与实际过程相符，或已注明偏离 |
| 4 | 产物根 | 全部任务产物在当前 Pack **唯一根**下（`--audit`） |
| 5 | 系统集合 | `system_ids` ⊆ 本机 `project_map`（脚本 T08）；路径经表「路径」列可解析 |
| 6 | 开放问题 | `open_questions` 已清零（或无此项且已声明） |
| 7 | 门禁状态 | 适用门禁均为 `passed` / 合法 `skipped`/`n/a` |
| 8 | 变更可指认 | 改过的仓与系统ID 可在交接中列出 |
| 9 | 敏感批注 | `sensitivity: gated` 时有人批记录 |
| 10 | 验证摘要 | 有最小验证说明（测例/编译/手验任选其相关者） |
| 11 | 反馈钩子 | 留有 `feedback.md` 或等价，供 lessons 回流 |
| 12 | 人收口 | 合并/发布仍由人点头（底座不自称已上线） |

未勾完不得宣称 topic 进度 100% / 已交付。
