# Design: config 控制面收敛（删冗余真源）

**Status:** Accepted（执行中）  
**Date:** 2026-07-19  
**Principles:** SSOT · YAGNI · 运行时与登记表分离

## Problem

hardcut 后日常已是 `user.yaml` + `packs.yaml`，但 `config/` 仍保留 Backstage 式登记层（`manifest` / `modules` / `registry` / `env` / `pack-indexes`），与 Pack SSOT 叠床架屋，维护成本高于收益。

## Keep

| File | Role |
|------|------|
| `user.yaml` (+ example) | 选型 |
| `packs.yaml` | Pack SSOT / 挂载 |
| `overrides.local.yaml` (+ example) | 本机路径 |
| `project_map.md` · `systems-graph.md` | 系统面 |
| `capabilities.yaml` | 基座能力 INDEX（会话按需） |

## Delete

| File | Why |
|------|-----|
| `manifest.yaml` | 入口目录与版本叙事；非运行时 |
| `modules.yaml` | 与 `packs.yaml` + `modules/*` 目录重复 |
| `registry.yaml` | Agent/Skill 路径表与 `external_packs` 双真源；发现改由文件系统 + packs |
| `env.yaml` | 与 manifest/packs 重复；根探测改认 `packs.yaml` |
| `pack-indexes/` | 非装配生成物 |
| `scripts/gen-pack-skill-indexes.mjs` | 仅服务 pack-indexes |

## Runtime marker

`resolveBlendHeartRoot`：`config/packs.yaml` 存在即底座根（替代 `env.yaml`）。
