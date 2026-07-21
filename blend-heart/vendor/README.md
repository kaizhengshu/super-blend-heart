# vendor

官方整包镜像（Method Pack / 上游源码）。放置判定见 [`standards/platform/skills.md`](../standards/platform/skills.md)。

| 目录 | 说明 |
|------|------|
| `BMAD-METHOD/` | BMAD 源码镜像 |
| `_bmad/` | BMAD 安装投影实体；根 `_bmad` 为 junction |
| `superpowers/` | 官方包 superpowers v6.1.1（本仓镜像） |
| `diagram-design/` | 官方包 diagram-design v2.0（本仓镜像） |

### BMAD

实体：`vendor/_bmad/`。缺根入口：`powershell -File scripts/link-bmad-root.ps1`。  
离线重装：[`modules/bmad/README.md`](../modules/bmad/README.md) · [`docs/howto/试用-BMAD.md`](../docs/howto/试用-BMAD.md)。

### Superpowers

整包：`active_pack: superpowers` + `bh-pack-skills` 挂载。  
产物：`../design-docs/superpowers/`。升级后：`scripts/link-superpowers-output.ps1`。  
说明：[`modules/superpowers/README.md`](../modules/superpowers/README.md)。

### Diagram Design

真源：`vendor/diagram-design/skills/diagram-design/`。  
按需入口：`plugin/hourly-skills/diagram-design/`（`bh-hourly-diagram-design`；不进 `base-index`）。  
产物：`../design-docs/diagrams/`。试用：[`docs/howto/试用-diagram-design.md`](../docs/howto/试用-diagram-design.md)。
