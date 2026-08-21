# 压缩保全（compaction-preserve）

本机主策略：**压缩后怎么恢复**（读哪些文件、说什么）。  
**挂不挂**引擎：`compaction_preserve`（`registry/system-capabilities.yaml` ⊕ Pack）。

| 文件 | 用途 |
|------|------|
| [`compaction-preserve.yaml`](./compaction-preserve.yaml) | 本机主策略 |
| [`compaction-preserve.yaml.example`](./compaction-preserve.yaml.example) | 模板 |

合并：`代码 defaults ＜ compaction-preserve.yaml ＜ packs/<id>/compaction-preserve.yaml`。

- Schema v1：`compaction_preserve_version` · `read_in_order` · `resume_hint`
- `read_in_order`：只列**文件**（相对 `blend-heart/` 根或绝对路径）

兼容旧名：`control/compaction-preserve/…`、`packs/*/compaction-preserve.yaml`、字段 `compaction_preserve_version`。
