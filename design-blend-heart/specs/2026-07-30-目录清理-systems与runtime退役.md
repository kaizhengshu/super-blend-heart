# 2026-07-30 · systems/ 与 control/runtime 退役

> 状态：**已落地**。本文覆盖 CURRENT / show_docs；更早 specs 中的路径以本文与 [`CURRENT.md`](../CURRENT.md) 为准。

## 决策

| 旧路径 | 处置 | 新真源 |
|--------|------|--------|
| `systems/systems-graph.md` | 删除 | 仓根 `AGENTS.md` / 团队知识库 |
| `systems/project_map.md` | 删除（含目录） | `config/project_map.md` |
| `systems/doc-index.yaml` | 已迁 | `registry/doc-index.yaml` |
| `systems/` 目录 | 删除 | — |
| `control/runtime/*.yaml` | 删除 | 共用能力→`system-capabilities` + `control/continuation|compaction-preserve`；独有门禁→提示词 |
| `bh-dev-assist-config.mjs` | 删除 | 无 YAML 门禁 loader |

## 分层（现行）

```text
config/                 本机必填（project_map；勿提交）
control/                pack-load · continuation · compaction-preserve
registry/               packs · doc-index · system-capabilities
packs/ · skills/        工作方式 · 技能
standards/              规范
.opencode/              宿主
tools/ · verification/
vendor/
```

**已取消：** `systems/` · `control/runtime/` · **P8 批跑 v1**（`batch-jobs.yaml` · `tools/bh-batch` · `bh-batch-lib`）· 宽口径万能 `config/`（吞 control）· `modules/` · `plugin/`。  
批跑待重设计。

## 兼容

代码**不再**回退读取 `systems/*`。本机须有 `config/project_map.md`（由 example 复制）。
