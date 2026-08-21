# BMAD 官方技能投影（Pack 专用）

> 实体：`vendor/_bmad`（根 `_bmad` junction）。  
> 本树在 `skills/pack/bmad/`，**不进** `.opencode/skills` 默认扫描。

挂载方式：

1. `user.active_pack: bmad` → `bh-pack-skills` 按 `packs.yaml` 注入 `skills.paths` + `permission.skill` 放开 `bmad-*`
2. 其它 Pack → **不挂**本树，并 deny `bmad-*`；开题确认后会 reload

官方 installer 默认装到 `.agents/skills/` 平铺。重装后按 [`packs/bmad/README.md`](../../../packs/bmad/README.md) 维护 junction 与 `skills/pack/bmad/` 投影。
