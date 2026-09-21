# Design: BMAD 安装投影布局（方案 A · Junction）

**Status:** Accepted · 已落地  
**Date:** 2026-07-19  
**Reject:** 方案 B（改写 `.opencode/skills/bmad` 路径）、方案 C（等上游可配置目录，短期不做）

## Problem

官方 BMAD installer / 技能正文硬编码 `{project-root}/_bmad/...`。若把安装树直接放在底座根目录，会污染分层；若强行只留 `vendor/_bmad` 而不保留根入口，技能全部失效。

## Decision（A）

| 路径 | 角色 |
|------|------|
| `vendor/_bmad/` | **实体**（core / bmm / scripts / config） |
| 根 `_bmad/` | **仅** Windows junction（或等价 symlink）→ `vendor/_bmad` |
| `.opencode/skills/bmad/` | 宿主技能投影（正文仍写 `{project-root}/_bmad`，经 junction 解析） |

重建入口：`node scripts/link-bmad-root.mjs（不依赖 PowerShell）`  
体检：`bh-doctor` 同时校验 `vendor/_bmad` 与根 `_bmad` 可解析。

## Non-goals

- 不批量改写官方投影 SKILL 内路径（方案 B：升级易碎）。  
- 不 fork `vendor/BMAD-METHOD` 改 `BMAD_FOLDER_NAME`。

## 推广规则（防根目录污染）

1. **禁止**为新增大功能再开根级运行时目录（`_foo/`、`foo-runtime/` 等）。  
2. 大包进 `vendor/<name>/`；Pack 只登记 `config/packs.yaml`；薄说明进 `modules/<pack>/`。  
3. 若上游 similarly 硬编码 `{project-root}/_xxx`：优先 **junction/适配层**（同本方案 A），不要改上游正文。  
4. 偶发能力进 `plugin/hourly-skills/`，不进根、不进默认可发现 `.opencode/skills/`。

## Verification

- [x] 实体在 `vendor/_bmad`  
- [x] 根 `_bmad` 为 junction  
- [x] `bh-doctor` 通过  
- [x] 文档：`modules/bmad/README.md` · `vendor/README.md` · howto
