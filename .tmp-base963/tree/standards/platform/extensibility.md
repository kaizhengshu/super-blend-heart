# 可扩展设计

会话三分法：**开题** `@bh-welcome` + `registry/packs.yaml` · **怎么做** `packs/<pack>/` · **约定与地图** `registry/doc-index.yaml`。

## 扩展轴

1. **Stack 技术栈**：`docs/stacks/<code>/` + `registry/doc-index.yaml` — 栈约定，非开题 Pack  
2. **Method Pack**：`packs/` + `registry/packs.yaml`（bh-dev-assist / bmad / superpowers / chat）  
3. **Agent**：`.opencode/agents/`（登记 agent_id）  
4. **Skill**：`skills/global` · `skills/pack` · `skills/hourly` — 见 [`skills.md`](./skills.md)  
5. **Tool**：`tools/`（bh-doctor · topic 脚本）

新增必须落入其一并更新登记。先搜后建：[`co-building.md`](./co-building.md)。

选型：`control/pack-load.yaml`（`active_pack`）+ `registry/packs.yaml`。  
开题路由：`standards/dev/pack-routing.md`。  
试用：`docs/howto/切换-Pack.md`。  
隔离：`standards/dev/pack-isolation.md`。  
结案：`standards/dev/delivery-audit.md`。

## Method Pack 对外接口

| 须声明 | 说明 |
|--------|------|
| 题目录挂靠根 | `registry/packs.yaml` 的 `output`（Pack 正文路径自定） |
| 开题契约 | `pack_id` 等（[`../dev/task-frontmatter.md`](../dev/task-frontmatter.md)） |
| 产物 seed（可选） | `packs/<id>/artifact-seed.yaml`（兼容旧名 `topic-init.yaml`） |
| 结案映射 | [`../dev/delivery-audit.md`](../dev/delivery-audit.md) |

模板：[`packs/_template/`](../../packs/_template/README.md)。

## 目录布局

| 路径 | 内容 |
|------|------|
| [`packs/`](../../packs/README.md) | Method Pack 正文 |
| [`docs/stacks/`](../../docs/stacks/) | 技术栈规范（java …） |
| [`skills/`](../../skills/) | global · pack · hourly |
| [`registry/packs.yaml`](../../registry/packs.yaml) | Pack 登记 SSOT |

BH 运行时**不读** `module.yaml`（仅 vendor/BMAD 安装器沿用该模式）。

## PR 检查

- [ ] 检索结论已写 — [`co-building.md`](./co-building.md)  
- [ ] Method Pack：`registry/packs.yaml` 完整（entry / output / skills / route_id）  
- [ ] Agent → `.opencode/agents/`；Skill → `skills/*` + 必要时 `doc-index.yaml`  
- [ ] `node tools/bh-doctor/index.mjs`

## 宿主投影

能力真源在 blend-heart；OpenCode 配置：`.opencode/opencode.json`。
