# Skill 放置

受众：底座扩展贡献者。  
Pack 挂载：[`registry/packs.yaml`](../../registry/packs.yaml)。底座 INDEX：[`doc-index.md`](./doc-index.md)。

## 四桶（R1 统一根 `skills/`）

| 桶 | 路径 | 加载 | 放什么 |
|----|------|------|--------|
| global | `skills/global/` | 全局加载 | 跨 Pack 通用、正文宜短 |
| hourly | `skills/hourly/<name>/` | 不自动加载，用户主动调用 | 个人 / 团队沉淀 |
| local | `skills/local/` | 本机试写 | 个人沉淀，试稳再升格 |
| pack | `skills/pack/<pack>/` | 工作方式需要 | 随 Pack 挂载的流程技能 |

会话红线：`AGENTS.md`。

### global 挂载策略（仍是同一桶）

| packs.yaml 键 | 何时挂 | 用途 |
|---------------|--------|------|
| `common_skills` | **非 Pack（welcome）也挂**；选 Pack 后同样挂 | 基座导引期就要用的跨 Pack 极短技能（通常 `skills/global`） |
| `pack_common_skills` | 仅已选 Pack（`resolveMount`） | Pack 流程才要的跨 Pack 技能（可指 global 子路径或 hourly） |

仓库默认挂载单独登记在 [`registry/skill-mounts.yaml`](../../registry/skill-mounts.yaml)。用户追加项写入
`%USERPROFILE%\\.config\\blend-heart\\skill-mounts.yaml`，不会覆盖或修改仓库默认值。控制台「设置 → 环境与能力 → Skills」页会分别说明两者的加载范围，并显示每条路径解析后的绝对路径。

路径既可以相对 `blend-heart/`，也可以使用盘符、UNC 或 POSIX 绝对路径。用户追加目录必须存在且至少包含一个 `SKILL.md`；无效项会在保存时拒绝，并在页面显示原因。

Welcome 另：`resolveGuideMount` 在 `local_skills` 未关时挂 `skills/local`（本机草稿）。

二者不重复：差在「开题要不要」。`pack_common_skills` **不是**第五桶。

## 快速判断（按序）

1. **全局加载、开题就要** → `skills/global/`（实现：`common_skills` / `pack_common_skills`，见下）  
2. **不自动加载、用户主动调用** → `skills/hourly/<id>/`  
3. **个人沉淀、先自己测试** → `skills/local/user/` 或 `skills/local/generated/`；试稳再升格  
4. **工作方式需要** → `skills/pack/<pack-id>/` + `registry/packs.yaml` 登记  
5. **外来整包源码** → `vendor/`；正文不改，只投影到 pack/hourly

## 落地检查

- [ ] 落入上表其一；ID 符合 [`naming.md`](./naming.md)  
- [ ] 与地图配套的 hourly → `registry/doc-index.yaml`  
- [ ] Pack 技能 → `registry/packs.yaml`，**不**重复写 global  
- [ ] local 不写 packs / doc-index；升格后再登记  
- [ ] 先搜后建见 [`co-building.md`](./co-building.md)
