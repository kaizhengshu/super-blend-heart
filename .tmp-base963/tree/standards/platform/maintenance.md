# 维护规范

## 版本

- 版本号以根目录 `README.md` 为准（不再双写 `env` / `manifest` / 根 CHANGELOG）  
- 破坏路径模型 / 产物契约 / 分层目录 → **MAJOR**，全员告知  
- 重大变更记在 PR 说明或 `../design-blend-heart/`（不在根目录堆 changelog）

## 变更边界

| 改动类型 | 可否在小版本做 |
|----------|----------------|
| 增 docs / standards 条文（非推翻） | 是 |
| 增 Agent / Skill（已落约定目录并登记） | 是 |
| 改 Pack `output`（题目录挂靠）或系统ID 语义 | 否，走 MAJOR |
| 删 `AGENTS.md` 原则或分层 | 否，走 MAJOR |

若涉 `project_map`、产物目录、Agent：同步相关 Skill / `packs.yaml` / `doc-index.yaml`；会话红线变更才改根 `AGENTS.md`（保持短）。底座地图改 [`docs/maintainers/底座维护.md`](../../docs/maintainers/底座维护.md)。

## 废弃

1. 文档标 deprecated  
2. 保留一版兼容说明  
3. 下一 MAJOR 删除

新增能力评审时对照 [`co-building.md`](./co-building.md)：未写检索结论、平行复刻 vendor 能力 → 默认不收。

## 发布前

- [ ] `bh-doctor` 通过  
- [ ] 重大变更有 PR / 设计记录  
- [ ] 无密钥进共享配置  
- [ ] 扩展类变更有「检索结论」或 docs-only 说明
