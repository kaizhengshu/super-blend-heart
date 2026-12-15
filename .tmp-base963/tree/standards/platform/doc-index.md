# 文档发现 INDEX（doc-index）

> **有效真源**：公共 [`registry/doc-index.yaml`](../../registry/doc-index.yaml) ⊕ 可选 Pack [`packs/<pack>/doc-index.yaml`](../../packs/)（合并 · 同 id Pack 覆盖）  
> 用途：**按需加载**跨 Pack 工作流必备约定/地图，以及 Pack 特有发现项。不是开题挂载表，也不是 Pack / vendor 工具目录，也不是 P2 能力登记册。  
> **公共只放跨 Pack 必备**；栈约定、hourly、Pack 流程地图放进对应 `packs/<pack>/doc-index.yaml`。  
> 装载：`LoadResult.contextPack.onDemand`；Pack 模式经 `chat.params` 写入 `input.system`（`[bh-doc-index]` 目录摘要）；闸门是 `when`。  
> 系统提示扩展（同进 `input.system`）：顶层 `system_nudge` → `[bh-system-nudge]`（全 Pack）；`pack_system_nudge` → `[bh-pack-system]`（可选叠加）。

| 用途 | 看 |
|------|-----|
| 开题 | `@bh-welcome` + [`registry/packs.yaml`](../../registry/packs.yaml) |
| 怎么做 | [`packs/<pack>/`](../../packs/)（默认 [`bh-dev-assist`](../../packs/bh-dev-assist/)） |
| 约定与地图（按需文档） | **有效 INDEX**（公共 ⊕ Pack） |
| vendor 按需包装 | [`skills/hourly/`](../../skills/hourly/)；整包走 Pack |

## 命名

| 项 | 约定 |
|----|------|
| 文件 | 公共 `registry/doc-index.yaml`；Pack 可选 `packs/<pack>/doc-index.yaml`（或 `packs.yaml` 的 `doc_index`） |
| 条目 id | 文档类 `doc-<主题>`；配套 hourly 仍用 `bh-hourly-<name>`；Pack 特有可用 `pack-…` / `<pack>-…` |
| 版本键 | `doc_index_version` |

> 旧名 `base-index` / 条目 `cap-*` / 字段 `presets.base` 已弃用。

## 接入两步（公共）

| 步 | 做什么 |
|----|--------|
| 1 | 写正文（共享地图/治理约定；本机 `project_map.md` 勿提交） |
| 2 | **跨 Pack 必备** → 公共 `registry/doc-index.yaml`；**Pack/栈/hourly 特有** → `packs/<pack>/doc-index.yaml` |

## Pack 叠加

| 规则 | 行为 |
|------|------|
| 无 Pack 文件 | 仅用公共 |
| entries | 合并；同 id **Pack 整条覆盖** |
| `exclude_ids` | 从有效表删除（显式，默认不用） |

设计全文：`design-blend-heart/specs/2026-07-27-doc-index-pack叠加-设计.md`。

进入 Pack 流程后，宿主把有效 INDEX 全表目录（id+summary+when+path）写入 `input.system`；按 `when` 再 `read` 原文。禁止预读全文、禁止把完整 LoadResult 写入 topic。

**不进本表**：
- 开题选型矩阵 → `standards/dev/pack-routing.md`（执行面 `@bh-welcome` + `packs.yaml`）
- 官方 Pack 整包技能 → `packs.yaml` + `packs/<pack>/`
- vendor 通用工具薄包装 → `skills/hourly/` + howto

## INDEX 字段（最少）

| 字段 | 说明 |
|------|------|
| `summary` | 一句话发现信息 |
| `path` | 原文路径（相对 blend-heart） |
| `when` | 何时才 `read` 原文 |
| `kind: hourly` | 可选；公司自建按需技能 |

## 与 Pack 的分工

| | 文档 INDEX | Pack |
|--|------------|------|
| 登记 | 公共 ⊕ 可选 Pack `doc-index.yaml` | `registry/packs.yaml` + `packs/<pack>/` |
| 何时用 | 声明后按需读约定/地图 | 开题选型与挂载；阶段读 pack 正文 |

## 检查

```bash
node tools/bh-doctor/index.mjs
node tools/bh-doctor/index.mjs --catalog
node verification/scripts/test-doc-index-merge.mjs
```
