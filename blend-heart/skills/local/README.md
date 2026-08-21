# skills/local/

本机 / 暂存 Skill 桶：**用户自写或系统生成，默认不进底座 PR**。

| 子目录 | 用途 |
|--------|------|
| `user/` | 人手写的草稿 |
| `generated/` | 会话 / 系统生成 |

## 挂载

- 目录存在且 `control/pack-load.yaml` 未设 `local_skills: false` 时，随 Pack 挂载注入 `skills.paths`
- **不**登记 `registry/packs.yaml` / doc-index
- 与 Pack `allow` 并存时，本桶技能名仍会单独放行

## 升格

试稳后搬到 `skills/hourly/` 或 `skills/pack/<id>/`，再 PR。判定见 [`standards/platform/skills.md`](../../standards/platform/skills.md)。
