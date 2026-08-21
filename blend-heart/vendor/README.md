# vendor

官方整包镜像（Method Pack / 上游源码）。放置判定见 [`standards/platform/skills.md`](../standards/platform/skills.md)。

| 目录 | 说明 |
|------|------|
| `BMAD-METHOD/` | BMAD 源码镜像 |
| `_bmad/` | BMAD 安装投影实体；根 `_bmad` 为 junction（指向本目录） |
| `superpowers/` | 官方包 superpowers（本仓镜像） |
| `diagram-design/` | 官方包 diagram-design（本仓镜像） |
| `mattpocock-skills/` | 官方包 mattpocock/skills（本仓镜像） |

### BMAD

实体：`vendor/_bmad/`。技能投影：[`skills/pack/bmad/`](../skills/pack/bmad/)。  
试用：[`packs/bmad/README.md`](../packs/bmad/README.md) · [`docs/howto/切换-Pack.md`](../docs/howto/切换-Pack.md)。

### Superpowers

挂载：`active_pack: superpowers` + `bh-pack-skills` → [`skills/pack/superpowers/`](../skills/pack/superpowers/)。  
产物：`../design-docs/superpowers/`。说明：[`packs/superpowers/README.md`](../packs/superpowers/README.md)。

### Diagram Design

真源：`vendor/diagram-design/skills/diagram-design/`。  
按需入口：[`skills/hourly/diagram-design/`](../skills/hourly/diagram-design/)（`bh-hourly-diagram-design`；不进公共 `doc-index`）。  
产物：`../design-docs/diagrams/`。试用：[`docs/howto/切换-Pack.md`](../docs/howto/切换-Pack.md)。

### Matt Pocock Skills

镜像：`vendor/mattpocock-skills/`（commit `5b15a47`；技能真源 `skills/engineering/` ⊕ `skills/productivity/`）。  
技能投影：[`skills/pack/mattpocock/`](../skills/pack/mattpocock/)（全量 25 个，保持上游命名）。  
挂载：`active_pack: mattpocock` + `bh-pack-skills` → `skills.paths`。  
产物：`../design-docs/mattpocock/`。说明：[`packs/mattpocock/README.md`](../packs/mattpocock/README.md)。
