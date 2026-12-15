# Skill 放置

受众：底座扩展贡献者。  
Pack 登记：[`registry/packs.yaml`](../../registry/packs.yaml)，独有技能在各 manifest 的 `skills`。底座 INDEX：[`doc-index.md`](./doc-index.md)。

## 四桶（R1 统一根 `skills/`）

| 桶 | 路径 | 加载 | 放什么 |
|----|------|------|--------|
| global | `skills/global/` | 默认由 `common_skills` 挂载 | 跨 Pack 通用、正文宜短 |
| hourly | `skills/hourly/<name>/` | 按配置挂载后调用；目录名不保证自动可见 | 个人 / 团队沉淀 |
| local | `skills/local/` | guide / Pack 默认挂载；兼容 `local_skills: false` | 个人沉淀，试稳再升格 |
| pack | `skills/pack/<pack>/` | 工作方式需要 | 随 Pack 挂载的流程技能 |

会话红线：`AGENTS.md`。

### global 挂载策略（仍是同一桶）

| skill-mounts.yaml 键 | 何时挂 | 用途 |
|---------------|--------|------|
| `common_skills` | **未选 Pack 也挂**；Pack 默认包含，可用 `include_common: false` 排除 | 导引期就要用的跨 Pack 技能 |
| `pack_common_skills` | 仅已选 Pack，且 `include_pack_common` 不为 false | Pack 流程通用技能，如 topic-progress |

仓库默认挂载单独登记在 [`registry/skill-mounts.yaml`](../../registry/skill-mounts.yaml)。用户追加项写入
`~\.config\blend-heart\skill-mounts.yaml`（`BH_CONFIG_HOME` 可覆盖目录），不会覆盖仓库默认值。Skills 页编辑两个公共追加列表，展示每项路径与校验状态；选中外部 Skill 后展示它的绝对路径。API 的 `entries[].abs` 提供挂载目录的绝对路径，页面不是实时会话挂载清单。

相对路径以 `blend-heart/` 为基准；绝对路径按运行平台的 Node 规则处理，不展开 `~`。用户追加目录必须存在且自身或子目录含 `SKILL.md`；保存时拒绝无效项，页面显示逐项原因。直接手改产生的无效项会进入解析诊断，不等于已成功挂载。

用户配置还支持 `packs.<id>: [目录...]`，追加到对应 Pack；由工作方式配置页或 API 编辑。`skill` 工具通过 `bh-session-skills-lib.js` 按当前/父会话解析，批跑额外路径也绑定会话；宿主 `config` 仅设置 guide 基线。

`resolveGuideMount` 与 `resolveMountForPack` 都在兼容字段 `local_skills` 未关时挂 `skills/local`。当前控制台 pack-load 保存只维护 `disabled_packs`，不会保留这个旧字段。

二者不重复：差在「开题要不要」。`pack_common_skills` **不是**第五桶。

## 快速判断（按序）

1. **开题就要** → `skills/global/` 并纳入 `common_skills`；仅 Pack 要用则纳入 `pack_common_skills`。
2. **按需调用** → `skills/hourly/<id>/`，通过挂载配置或文档发现入口提供。
3. **个人沉淀、先自己测试** → `skills/local/user/` 或 `skills/local/generated/`；试稳再升格  
4. **工作方式需要** → `skills/pack/<pack-id>/` + Pack manifest 的 `skills`。
5. **外来整包源码** → `vendor/`；正文不改，只投影到 pack/hourly

## 落地检查

- [ ] 落入上表其一；ID 符合 [`naming.md`](./naming.md)  
- [ ] 与地图配套的 hourly → `registry/doc-index.yaml`  
- [ ] Pack 技能 → 对应 manifest 的 `skills`，**不**重复写 global。
- [ ] local 不写 packs / doc-index；升格后再登记  
- [ ] 先搜后建见 [`co-building.md`](./co-building.md)
