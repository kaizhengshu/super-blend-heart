# control/batch/ · 跑批 SSOT（P8 重设计）

> 设计：[`design-blend-heart/specs/2026-08-06-控制台与跑批-design.md`](../../design-blend-heart/specs/2026-08-06-控制台与跑批-design.md)  
> **状态：** P1–P3 闭环 **✅ 2026-08-12** · 默认实连（不设或 `BH_BATCH_STUB=0`）；模拟需显式 `BH_BATCH_STUB=1`

## 文件

| 文件 | 用途 | 状态 |
|------|------|------|
| [`jobs.yaml`](./jobs.yaml) | 定时任务实例（Job） | live（API 维护） |
| [`jobs.yaml.example`](./jobs.yaml.example) | 新机器模板 | 示例 |
| [`scheduler.yaml`](./scheduler.yaml) | 调度器全局参数 | live |
| [`scheduler.yaml.example`](./scheduler.yaml.example) | 调度器模板 | 示例 |
| `platform-templates.yaml` | 底座任务模板（Git 管理，人工审核后分发） | **✅** |
| `templates.yaml` | 用户自定义模板（仅本地） | P2+ CRUD |
| `maintenance-audit.json` | 底座维护任务暂停/删除审计 | 运行态 |
| `runs/` | 执行历史 Run | **✅** |
| `deliveries/` | 任务报告投递 | **✅ file** |
| `trigger-queue/` | 立即跑入队 | **✅** |

> `skillPaths`（任务与模板均支持）与 `packs.yaml` 技能字段同口径：相对 `blend-heart/` 根目录，或直接填绝对路径（如 `D:/shared-skills/team-audit`）。

模板和任务的执行字段统一；管理范围由 `scope=user|base`、`managedBy`、`visibility`、`distribution`、`reviewStatus` 和来源链字段表达。用户模板可直接升级为待人工审核底座模板，底座模板可复制为独立用户模板。任务列表默认只显示用户任务，底座维护任务需要 `includeBase=true` 才返回；暂停或删除底座任务必须携带确认影响和原因。

## 写职责（硬）

| 写者 | 可写 |
|------|------|
| `bh-console-api` | `jobs.yaml`、`trigger-queue/` |
| `bh-scheduler` | `runs/`、`runs-index.json`、消费 trigger-queue |

**不得**改写 `control/pack-load.yaml`（批跑 Pack 用 job 内 `packId` 装载）。

## 调度与 Runner

```bash
# stub（显式模拟）
BH_BATCH_STUB=1 node tools/bh-scheduler/index.mjs --once

# OpenCode 实连（默认；需 opencode serve @ runner.yaml 的 url）
BH_BATCH_STUB=0 node tools/bh-scheduler/index.mjs --once

# 取消 running run
curl -X POST http://127.0.0.1:8787/api/v1/batch/runs/<runId>/cancel
```

> **进程纪律：** 实连模式下只允许 `bh-console-api` 一个进程跑 tick（其进程内已含调度循环）。
> 不要再另起 `BH_BATCH_STUB=0 node tools/bh-scheduler/index.mjs --loop`——第二个进程拿不到托管
> OpenCode 的进程内状态，会落到 `runner.yaml` 的陈旧 URL 上，导致 `postPrompt failed: 404 / prompt_not_in_session`。

## 控制台 API（已实现 · P0/P1）

```bat
# 实连（默认）— OpenCode HTTP，跑批会真调 Agent
node tools/bh-console-api/index.mjs --port 8787

# 模拟 stub — 不连 OpenCode，适合测调度链路
set BH_BATCH_STUB=1 && node tools/bh-console-api/index.mjs --port 8787
# 或显式实连：.\tools\bh-console-api\start-live.bat --port 8787
```

实连前置：本机 OpenCode 已 `serve`，地址见 [`runner.yaml`](./runner.yaml) 的 `opencode.url`（默认 `http://127.0.0.1:4096`）。
托管场景（控制台自管实例）连接解析为**写即读**：先取进程内托管 URL，缺失时复用
[`opencode-link.json`](./opencode-link.json) 的 `lastPort`（探测健康即采纳，不重复 spawn），
`runner.yaml` 仅作 standalone 最终兜底。

Runner 通过 **OpenCode HTTP API**（session + message + 轮询），不是 Node SDK；插件侧才用 `@opencode-ai/plugin`。

**OpenCode 版本兼容**（`tools/bh-batch-runner/opencode.mjs`）：

- OC 1.18+：优先 `POST /api/session/:id/prompt`（body `{ agent, prompt: { text } }`），200 后轮询消息落位。
- OC 1.3.9 及旧版（无 `/api/*` 路由）：自动回退 `POST /session/:id/prompt_async`（body `{ agent, parts:[{type:"text",text}] }`，204 即受理），最后兜底 `POST /session/:id/message`（同步阻塞到本轮回复）；`/session/:id/agent` 不存在时由 prompt body 的 `agent` 字段生效。
- 发消息失败也会把会话写回 run 记录，详情页可关联到本次会话。
- 兼容验证：`node tools/bh-batch-runner/test-v139-compat.mjs`（已用真实 opencode 1.3.9 实测调度 run 通过）。

- `GET  http://127.0.0.1:8787/api/v1/health` — 含 opencode 探测 + `batch.stub`
- `PATCH http://127.0.0.1:8787/api/v1/pack/topics/:taskId/progress`

Runner L1：`runner.yaml` `opencode.idleConfirmMs`（默认 90000）· `completionMaxAsks`（默认 3）。装载失败时 run JSON 与 delivery 均带 `loadErrors`。

研发任务真源：`../design-docs/<pack-output>/<task_id>/topic-progress.md`（经 `bh-topic-progress-lib`）。

## 实连运维约束（避免 postPrompt failed）

- **只允许一个调度进程**：见上文「进程纪律」；重启 console-api 前先确认没有残留的
  `bh-scheduler` / 旧 `bh-console-api` 进程。
- **重启后先看健康**：访问 `http://127.0.0.1:8787/api/v1/health`，确认 `opencode.ok=true`
  且 URL 指向当前托管实例（应复用 `opencode-link.json` 的 lastPort）后再触发任务。
- **postPrompt failed 按状态码定位**：
  - `404` / `prompt_not_in_session` → 会话在目标实例上不存在（实例错位 / serve 重启丢会话）；
    发消息已会自动新建会话重试一次。
  - `200` + SPA 页面（`spa_fallback`）/ `route_absent` 等错误体 → 目标实例上没有可路由的会话或
    agent（实例错位 / serve 版本不支持该 prompt 路由）；同样会自动新建会话重试一次。
  - `0` + timeout / aborted → 会话忙或实例无响应（同一 session 不能并发 prompt）。
  - `500` → opencode 服务内部错误，查看对应 serve 输出。
- **续跑任务建议 `sessionMode: new`**：每次 run 独立会话，上下文由 task-topic/topic-progress 恢复，
    避免 bind 会话跨实例失效。若 bind 会话失效被自动补建，job 的 `sessionId` 会回写为新会话，
    不会残留旧 id。
