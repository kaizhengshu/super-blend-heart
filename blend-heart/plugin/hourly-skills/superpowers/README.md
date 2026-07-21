# Superpowers 技能投影（Pack 专用）

> 上游镜像：`vendor/superpowers/`。  
> 本树在 `plugin/hourly-skills/superpowers/`，**不进** `.opencode/skills` 默认扫描。

挂载：`user.active_pack: superpowers` → `packs.yaml` → `bh-pack-skills` 注入 `skills.paths`。  
Bootstrap：`bh-pack-skills` 读取本树下 `using-superpowers/SKILL.md`。

命令薄指针：`.opencode/commands/superpowers-*.md`（`node scripts/gen-superpowers-commands.mjs`）。
