# 可扩展设计

会话三分法：**开题** `@bh-welcome` + `packs.yaml` · **怎么做** `modules/<pack>/` · **约定与地图** `base-index.yaml`。

## 扩展轴

1. **模块 Module**：领域能力包（java / fe / qa…）  
2. **Method Pack**：流程包（`kind: method_pack`，如 `bh-dev-assist` / `bmad` / `superpowers`）  
3. **Agent**：流水线角色（登记 agent_id）  
4. **Skill**：默认或 hourly（登记 skill_id）——放置判定见 [`skills.md`](./skills.md)  
5. **Tool**：`plugin/tools`  

新增必须落入其一并更新清单。先搜后建：[`co-building.md`](./co-building.md)。

选型：`config/user.yaml`（`active_pack`）+ `config/packs.yaml`。  
开题路由：`standards/dev/pack-routing.md`。  
试用：`docs/howto/切换-Pack.md`。  
隔离：`standards/dev/pack-isolation.md`。  
门禁：`standards/platform/gates.md`。

## Method Pack 对外接口

接入或替换时对齐治理层：

| 须声明 | 说明 |
|--------|------|
| 唯一产物根 | `packs.yaml` 的 `output`（相对 `blend-heart/`） |
| 支持的门禁 ID | 见 [`gates.md`](./gates.md) |
| 开题字段 | 是否识别 `intensity` / `sensitivity`（[`../dev/task-frontmatter.md`](../dev/task-frontmatter.md)） |
| 结案映射 | 能否勾选 [`../dev/delivery-audit.md`](../dev/delivery-audit.md) |

模板：[`modules/_template-method/`](../../modules/_template-method/README.md)。

## 模块目录

索引：[`modules/README.md`](../../modules/README.md)。

```
modules/
  README.md
  core/ · java/
  bh-dev-assist/ · bmad/ · superpowers/
  _template/ · _template-method/
```

`module.yaml` 最小字段示例：

```yaml
code: java
name: "Java / 后端专项"
version: "0.1.0"
enabled_by_default: true
depends_on: [core]
provides:
  docs: [docs/stacks/java]
```

Method Pack 另需：`kind: method_pack`，并在 `config/packs.yaml` 登记。

## PR 检查

- [ ] 检索结论已写（capabilities / packs / vendor / docs）— [`co-building.md`](./co-building.md)  
- [ ] `module.yaml` 完整（若动模块）  
- [ ] Method Pack：`config/packs.yaml` 条目完整（entry / output / skills）  
- [ ] Agent 落 `.opencode/agents/`；Skill 按约定目录写入 `base-index.yaml` / `packs.yaml`  
- [ ] 跑 `node plugin/tools/bh-doctor/index.mjs`

## 宿主投影

能力真源在 blend-heart；按宿主生成命令/技能入口。OpenCode 配置：`.opencode/opencode.json`。
