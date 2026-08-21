# CURRENT — blend-heart 已落地架构快照

> 更新日期：2026-08-17（对齐现仓：跑批 P8 重设计落地 · 题进度账本 · bh-web / bh-agent）  
> 2026-08-21 工作区整合：移除嵌套 `super-blend-heart/` 层，仓库根上移一层；`blend-heart/` 现与 `design-docs/`、`design-blend-heart/`、`test-blend-heart/` 同级（pack output `../design-docs/<pack>` 映射不变）。  
> 用途：对齐「现在到底长什么样」。路径冲突以本文与现仓为准；更早 specs 作历史。  
> **结构图：** [`show_docs/diagrams/01-base-architecture.html`](./show_docs/diagrams/01-base-architecture.html) · 控制台帮助/架构图

## 1. 产品定位

公司在 **OpenCode** 上的方法与能力底座：统一配置、通用能力、可插拔 Method Pack。  
服务多业务仓；业务仓与任务产物均在底座外。观测面：`bh-web` 控制台 · `bh-agent` 融融。

## 2. 边界（硬）

| 是底座 | 不是底座 |
|--------|----------|
| `blend-heart/` | `../design-docs/`（L5 topic 产物） |
| | `../test-blend-heart/`（验收夹具） |
| | `../design-blend-heart/`（设计记忆） |
| | 公司业务仓（系统 ID + `config/project_map.md`） |

## 3. 分层 → 目录（现仓）

```text
config/                本机必填（project_map；勿提交）
control/               L1 Pack 装载 · continuation · compaction-preserve · batch/
registry/              L2 登记册（packs · doc-index · system-capabilities · system-nudge · welcome-boot）
packs/ · skills/       L2 工作方式正文 · 技能四槽（global/pack/hourly/local）
standards/ · docs/     L3 规范 · howto · stacks
.opencode/             L4 宿主（agents / plugins×3 / lib）
bh-web/ · bh-agent/    观测面（控制台 · 融融）
tools/ · verification/ 维护 CLI · 调度 · console-api · 测试
vendor/                上游只读镜像
```

设计真源：`design-blend-heart/specs/`。人类 howto：`blend-heart/docs/`。

## 4. 控制面 SSOT

| 文件 | 层 | 角色 |
|------|-----|------|
| `control/pack-load.yaml` | L1 | `active_pack` · `disabled_packs` |
| `control/continuation/` · `control/compaction-preserve/` | L1 | 弱催办 / 压缩保全本机策略 |
| `control/batch/` | L1 | 跑批 SSOT：jobs · templates · runs · deliveries |
| `packs/*/system-capabilities.yaml` | L2 | 共用能力挂不挂（proximity · compaction · weak_continuation） |
| `registry/packs.yaml` | L2 | **登记层**：Pack 开题/挂载索引 |
| `registry/system-capabilities.yaml` | L2 | 系统基础能力清单 |
| `registry/doc-index.yaml` · `system-nudge.md` · `welcome-boot.md` | L2 | 发现 INDEX · 系统提示 · 开题 boot |
| `config/project_map.md` | 本机 | 系统 ID ↔ 路径（gitignore；必填） |
| 题目录 `topic-progress.md` | L5 桥接 | summary / next / native_hint（宿主写钩子 + skill） |

**装载唯一出口：** `resolveLoadResult()` → `.opencode/lib/bh-load-result-lib.js`  
**底座根探测：** 存在 `registry/packs.yaml`。

**已取消（勿恢复）：** `systems/` · `control/runtime/` · 宽口径万能 `config/` · 旧 P8 `batch-jobs.yaml` / `bh-batch*` v1 路径（现仓用 `control/batch/` 重设计）

## 5. Pack 模型

官方 Pack：`chat` · `bh-dev-assist` · `bmad` · `superpowers`。  
开题 `@bh-welcome` → 写 `active_pack` → reload；**同一 session 不换 Pack**。  
产物只写当前 Pack 的 `output`（默认 `../design-docs/<pack>/`）。

2026-08-22 新增官方 Pack：`mattpocock`（mattpocock/skills 全量 25 技能投影，route `4`）。

## 6. AGENTS.md

根 `AGENTS.md` = 控制面透镜（分层 · 边界 · 纪律）。  
开题交互由 `@bh-welcome` + 插件负责。

## 7. Skill 四槽

| 目录 | 加载 |
|------|------|
| `skills/global/` | 每会话 common（`registry/packs.yaml` → `common_skills`） |
| `skills/pack/<pack>/` | Pack 投影（bmad · superpowers） |
| `skills/hourly/<name>/` | 按需；`pack_common_skills` 可常挂（如 topic-progress） |
| `skills/local/user/` | 本机草稿（pack-load `local_skills`） |
| `vendor/` | 只读上游；经 pack/hourly 投影 |

`skills.paths` **由插件运行时注入**。

## 8. 维护 CLI / 观测

| 命令 / 面 | 作用 |
|-----------|------|
| `node tools/bh-doctor/index.mjs` | 底座体检 |
| `node tools/topic/bh-topic-*.mjs` | topic 契约 |
| `node tools/bh-console-api/index.mjs` | 控制台 API（:8787） |
| `node tools/bh-scheduler/index.mjs` | 跑批调度 |
| `bh-web/` | 控制台前端 |
| `bh-agent/` | 融融助手 |

## 9. 改造检查清单

- [ ] 新 Pack：`registry/packs.yaml` + `packs/<id>/` + 薄 Agent  
- [ ] hourly 正文：`skills/hourly/`，不进 `.opencode/skills/`  
- [ ] 跑 `verification/README.md` 相关单测 + `bh-doctor`  
- [ ] 设计先落 `design-blend-heart/specs/`，再动代码  
- [ ] 架构图变更同步：`show_docs/diagrams/01-base-architecture.html` + 控制台帮助/架构图  

## 10. 决策时间线（索引）

| 日期 | 文档 | 状态 |
|------|------|------|
| 2026-07-23 | `specs/2026-07-23-底座架构-需求讨论.md` | 架构 SSOT |
| 2026-07-27 | `specs/2026-07-27-目录结构-重设计.md` | R1 已落地 |
| 2026-08-06 | `specs/2026-08-06-控制台与跑批-design.md` | 跑批/控制台 |
| 2026-08-17 | `show_docs/diagrams/01-base-architecture.html` | 结构图对齐现仓 |
| 2026-08-22 | 集成 mattpocock/skills 为第 5 个 Pack（`registry/packs.yaml` · `skills/pack/mattpocock` · `vendor/mattpocock-skills`） | 已落地 |
