# CURRENT — blend-heart 已落地架构快照

> 更新日期：2026-07-19  
> 用途：改造前对齐「现在到底长什么样」；细节决策见 `specs/`。

## 1. 产品定位

公司在 **OpenCode** 上的方法与能力底座：统一配置、通用能力、可插拔 Method Pack。  
服务多业务仓；业务仓与任务产物均在底座外。

北极星（摘要）：高质量跨系统交付、少沟通、共建少造轮子；朝最小干预完整交付演进。

## 2. 边界（硬）


| 是底座            | 不是底座                                |
| -------------- | ----------------------------------- |
| `blend-heart/` | `../design-docs/`（topic 产物）         |
|                | `../test-blend-heart/`（验收夹具）        |
|                | `../design-blend-heart/`**（本设计记忆）** |
|                | 公司业务仓（系统 ID + overrides）            |


## 3. 分层（运行时）

```text
AGENTS.md              会话短红线（安全/隔离/UX；非说明书）
config/                控制面 SSOT
.opencode/             宿主投影（agents / commands / skills / plugins）
modules/               Pack 接入薄层与流程正文
standards/             开发/平台契约（按需读）
docs/                  人类 howto / 维护地图（非设计真源）
plugin/hourly-skills/  按需技能正文（仅 command / 明文启用）
plugin/tools/          CLI（bh-doctor）
vendor/                官方镜像（BMAD-METHOD / superpowers / …）
vendor/_bmad/          BMAD 安装投影实体
_bmad/                 仅 junction → vendor/_bmad（技能硬编码路径）
```

设计真源在 `design-blend-heart/`，不在底座内堆规格。

## 4. config/（已收敛）

日常用户只碰：

- `user.yaml` → `active_pack` 等选型  
- `overrides.local.yaml` → 本机路径

正式控制面：


| 文件                                    | 角色                                            |
| ------------------------------------- | --------------------------------------------- |
| `packs.yaml`                          | Pack SSOT（entry / skills / output / route_id） |
| `capabilities.yaml`                   | 基座能力 INDEX                                    |
| `project_map.md` · `systems-graph.md` | 系统面                                           |
| `user.yaml` · `overrides.local.yaml`  | 选型 / 本机                                       |


**已删（勿恢复）：** `manifest` · `modules.yaml` · `registry` · `env` · `profiles/` · `workflows.yaml` · `pack-indexes/`

挂载只认：`user.yaml` ⊕ `packs.yaml`（`resolveMount`）。  
底座根探测：存在 `config/packs.yaml`。

规格：`specs/2026-07-19-config-ssot-slim-design.md` · `specs/2026-07-17-clean-base-hardcut-design.md`

## 5. Pack 模型

官方 Pack：`dev-orch` · `bmad` · `superpowers`。  
开题引导写 `active_pack` → 立即 reload；**同一 session 禁止换 Pack**。  
产物只写当前 Pack 的 `output`。

规格：`specs/2026-07-17-company-pack-platform-spec.md`（部分字段已被 hardcut 取代，以 hardcut + CURRENT 为准）。

## 6. [AGENTS.md](http://AGENTS.md)

根 `AGENTS.md` = MUST / MUST NOT 短红线（路径、系统 ID、Pack 锁、产物根、中文、vendor、私密文件）。  
开题「怎么用」由 welcome 插件负责；不写必读清单 / howto / CLI。

规格：`specs/2026-07-17-agents-md-safety-ux-design.md`

## 7. Skill 三槽


| 目录 | 加载 |
|------|------|
| `.opencode/skills/` | Pack / 默认可挂载发现 |
| `plugin/hourly-skills/` | **仅** `/bh-hourly-*` 或用户明文启用 |
| `vendor/` | 官方整包镜像，不直接当会话槽 |

按需正文在 `plugin/`（团队扩展），不在宿主 `skills/` 树，避免误挂载与自动发现。

## 8. 文档与图纸落点


| 内容                   | 放哪                                       |
| -------------------- | ---------------------------------------- |
| 设计规格 / 计划 / 思考       | `design-blend-heart/`                    |
| 开会 HTML·SVG、架构宣传图    | `test-blend-heart/docs/design-diagrams/` |
| Day-1 / howto / 维护地图 | `blend-heart/docs/`（运行期人类文档）             |
| 契约条文                 | `blend-heart/standards/`                 |




## 9. 改造时检查清单

- [ ] 读改是否破坏「用户 ≤2 文件」  
- [ ] Pack 字段是否只进 `packs.yaml`（禁止再开平行登记表）  
- [ ] 新能力先搜 `capabilities` / `packs` / `vendor`  
- [ ] hourly 正文只进 `plugin/hourly-skills/`，不进 `.opencode/skills/`  
- [ ] **禁止**新增大功能根目录；上游硬编码路径用 junction（`specs/2026-07-19-bmad-vendor-junction-design.md`）  
- [ ] 新设计先落本仓 `specs/`，再动代码  
- [ ] 跑 `node plugin/tools/bh-doctor/index.mjs`



## 10. 决策时间线（索引）


| 日期         | 文档                                      | 状态                       |
| ---------- | --------------------------------------- | ------------------------ |
| 2026-07-17 | `specs/…-company-pack-platform-spec.md` | Accepted（部分被 hardcut 覆盖） |
| 2026-07-17 | `specs/…-clean-base-hardcut-design.md`  | Accepted · 已实现           |
| 2026-07-17 | `specs/…-agents-md-safety-ux-design.md` | Accepted · 已实现           |
| 2026-07-19 | `specs/…-config-ssot-slim-design.md`    | Accepted · 已实现           |
| 2026-07-19 | hourly → `plugin/hourly-skills/`        | 已落地（最终落点）             |
| 2026-07-19 | `_bmad` 实体 → `vendor/_bmad` + 根 junction | Accepted · 见 `specs/…-bmad-vendor-junction-design.md` |
| 2026-07-19 | 设计记忆迁出至本仓                               | 本文件                      |


