# BMAD 官方技能投影（Pack 专用）

> 实体：`vendor/_bmad`（根 `_bmad` junction）。  
> 本树在 `plugin/hourly-skills/bmad/`，**不进** `.opencode/skills` 默认扫描。

挂载方式：

1. `user.active_pack: bmad` → `bh-pack-skills` 按 `packs.yaml` 注入 `skills.paths` + `permission.skill` 放开 `bmad-*`
2. 其它 Pack → **不挂**本树，并 deny `bmad-*`；开题确认后会 reload

官方 installer 默认装到 `.agents/skills/` 平铺。重装后：

```bash
node scripts/nest-bmad-skills.mjs
```

入口：挂载 Pack 后用 **skill `bmad-*`**（主入口 `bmad-help`）。**不再**投影 `.opencode/commands/bmad/`（避免命令面板噪音；重装官方 installer 若又生成命令，可删掉该目录）。
