# Superpowers 技能投影（Pack 专用）

> 上游镜像：`vendor/superpowers/`。  
> 本树在 `skills/pack/superpowers/`，**不进** `.opencode/skills` 默认扫描。

挂载：`control/pack-load.yaml` → `active_pack: superpowers` → `registry/packs.yaml` → `bh-pack-skills` 注入 `skills.paths`。  
入口技能：本树下 `using-superpowers/SKILL.md`（Pack 的 `entry`）。

用法：开题选 route `3` / `@bh-welcome`，或见 [`docs/howto/切换-Pack.md`](../../../docs/howto/切换-Pack.md)。  
**没有**单独的 `bh-hourly-superpowers`；方法论走本 Pack，不走 hourly。
