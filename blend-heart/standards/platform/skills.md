# Skill / vendor 放置

受众：底座扩展贡献者。约定**能力文件放哪**。  
Pack 挂载：[`config/packs.yaml`](../../config/packs.yaml)。底座 INDEX：[`base-index.md`](./base-index.md)。

## 三处各干什么

| 位置 | 加载 | 放什么 |
|------|------|--------|
| `.opencode/skills/` | 自动 | 极短、几乎每会话都用的可复用步骤 |
| `plugin/hourly-skills/` | 显式启用 | 偶发、步骤多、或「入口 + 厚内容」 |
| `vendor/` | 经 Pack / hourly 引用 | 官方整包镜像（Method Pack / 上游源码） |

会话红线写在 `AGENTS.md`。

## 判定（按序）

1. **几乎每个会话都要用，且正文能压到很短？**  
   → `.opencode/skills/` + `bh-skill-*`  

2. **仅特定场景、先启用再跑？**  
   → `plugin/hourly-skills/<name>/` + `bh-hourly-*`  

3. **外来整包方法论（多 skill、靠覆盖升级）？**  
   → `vendor/<pack>/` + `packs.yaml`；需要时在 `plugin/hourly-skills/` 留薄包装  
   → 单技能工具向包：正文可在 hourly；**不**强制进 `base-index.yaml`

## 落地检查

- [ ] 落入上表其一；ID 符合 [`naming.md`](./naming.md)  
- [ ] 公司自建、与地图配套的 hourly → `base-index.yaml`；Pack 技能 → `packs.yaml`  
- [ ] vendor 薄包装：留在 `plugin/hourly-skills/` + howto；不必进基座 INDEX  
- [ ] 先搜后建见 [`co-building.md`](./co-building.md)  
