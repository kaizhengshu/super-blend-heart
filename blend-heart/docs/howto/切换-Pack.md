# 切换 Pack

**挂载真源**：[`config/packs.yaml`](../../config/packs.yaml)。  
**怎么选**：[`pack-routing.md`](../../standards/dev/pack-routing.md)。

## 推荐方式（开题）

`@bh-welcome` 回 **`0`–`3`** → 插件写入 `user.active_pack` 并 **reload** → 切到对应主 Agent。

| 回 | `active_pack` | 主 Agent | 产物根 |
|----|---------------|----------|--------|
| 0 | `chat` | `@bh-chat` | `../design-docs/chat/` |
| 1 | `bh-dev-assist` | `@bh-dev-assist` | `../design-docs/bh-dev-assist/` |
| 2 | `bmad` | `@bh-bmad` | `../design-docs/bmad-output/` |
| 3 | `superpowers` | `@bh-superpowers` | `../design-docs/superpowers/` |

## 手工改配置

编辑 `config/user.yaml` 的 `active_pack`，**新开 session**（同一 topic 不中途窜 Pack，见 [`pack-isolation.md`](../../standards/dev/pack-isolation.md)）。

试验 Pack：`user.yaml` → `experimental_packs`。

约定与地图仍查 [`base-index.yaml`](../../config/base-index.yaml)。

试用细节：[`试用-BMAD.md`](./试用-BMAD.md) · [`试用-Superpowers.md`](./试用-Superpowers.md)。
