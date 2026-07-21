# 底座 INDEX（最简规范）

> **一条真源**：[`config/base-index.yaml`](../../config/base-index.yaml)  
> 用途：**查底座约定与系统地图**（可含公司自建、与地图配套的 hourly）。不是开题挂载表，也不是 Pack / vendor 工具目录。

| 用途 | 看 |
|------|-----|
| 开题 | `@bh-welcome` + [`config/packs.yaml`](../../config/packs.yaml) |
| 怎么做 | [`modules/<pack>/`](../../modules/)（默认 [`bh-dev-assist`](../../modules/bh-dev-assist/)） |
| 约定与地图 | **本文 / `base-index.yaml`** |
| vendor 按需包装 | [`plugin/hourly-skills/`](../../plugin/hourly-skills/)；整包走 Pack |

## 接入三步

| 步 | 做什么 |
|----|--------|
| 1 | 写正文（如 `docs/stacks/...`、共享 `config/systems-graph.md`、公司自建 `plugin/hourly-skills/<name>/SKILL.md`；本机 `project_map.md` 勿提交） |
| 2 | 在 `base-index.yaml` → `entries:` 加一条（`summary` / `path` / `when`） |
| 3 | 把 id 放进 `presets.base` |

进入 Pack 流程后（如 `@bh-dev-assist`）声明 `presets.base` 的 id+summary；按 `when` 再 `read` 原文。

**不进本表**：
- 开题选型矩阵 → `standards/dev/pack-routing.md`（执行面 `@bh-welcome` + `packs.yaml`）
- 官方 Pack 整包技能 → `packs.yaml` + `modules/<pack>/`
- vendor 通用工具薄包装 → `plugin/hourly-skills/` + howto

## INDEX 字段（最少）

| 字段 | 说明 |
|------|------|
| `summary` | 一句话发现信息 |
| `path` | 原文路径（相对 blend-heart） |
| `when` | 何时才 `read` 原文 |
| `kind: hourly` | 可选；公司自建按需技能 |

## 与 Pack 的分工

| | 底座 INDEX | Pack |
|--|------------|------|
| 登记 | `base-index.yaml` | `packs.yaml` + `modules/<pack>/` |
| 何时用 | 声明后按需读约定/地图 | 开题选型与挂载；阶段按 modules 正文 |

## 检查

```bash
node plugin/tools/bh-doctor/index.mjs
node plugin/tools/bh-doctor/index.mjs --catalog
```
