# Matt Pocock 技能投影（Pack 专用）

> 上游镜像：`vendor/mattpocock-skills/`（commit `5b15a47`）。  
> 本树在 `skills/pack/mattpocock/`，**不进** `.opencode/skills` 默认扫描。

挂载：`registry/packs.yaml` → `packs.mattpocock.skills` → `bh-pack-skills` 注入 `skills.paths`。  
入口技能：本树下 `ask-matt/SKILL.md`（Pack 的 `entry`，技能路由）。

全量 25 个技能（工程 18 + 效率 7），保持上游命名。技能内 `/x` 斜杠写法在 OpenCode 中等价于按技能名调用。

底座纪律适配：
- `setup-matt-pocock-skills` / `to-spec` / `to-tickets` / `triage` 一律走 **local files 模式**，spec / tickets / CONTEXT / ADR 落在当前题目录。
- 不配置 GitHub / Linear；与「产物只写 Pack output」冲突时以底座纪律为准。

用法：开题选 route `4` / `@bh-welcome`，或见 [`docs/howto/切换-Pack.md`](../../../docs/howto/切换-Pack.md)。
