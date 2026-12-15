# bh-console-api

blend-heart 控制台薄 BFF（P0 起步 · 研发任务）。

## 启动

一键（构建/托管前端 + 本进程调度）：

```bat
cd blend-heart
.\start-bh-web.bat
```

只起 API：

```bash
cd blend-heart
node tools/bh-console-api/index.mjs
# 或指定端口
node tools/bh-console-api/index.mjs --port 8787
```

## API

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | `/api/v1/health` | 健康检查 |
| GET | `/api/v1/modules` | 模块槽 |
| GET | `/api/v1/pack/topics` | 研发任务列表 |
| GET | `/api/v1/pack/topics/:taskId` | 详情 |
| PATCH | `/api/v1/pack/topics/:taskId/progress` | 写 topic-progress |
| GET/POST | `/api/v1/batch/jobs` | 任务列表 / 创建 |
| GET/PATCH/DELETE | `/api/v1/batch/jobs/:id` | 单任务 |
| POST | `/api/v1/batch/jobs/batch-delete` | 批量删除；底座任务需要 `confirmBaseImpact` 与 `reason` |
| POST | `/api/v1/batch/jobs/:id/run` | 立即跑（stub → runs SSOT） |
| GET | `/api/v1/batch/runs` | 执行历史 |
| GET/POST | `/api/v1/notifications` | 消息列表 / 写入（支持 `status`、`messageKind` 筛选） |
| GET | `/api/v1/notifications/unread-count` | 未读数 |
| POST | `/api/v1/notifications/:id/read` / `unread` | 单条已读 / 未读 |
| POST | `/api/v1/notifications/read-all` | 全部标记已读 |
| DELETE | `/api/v1/notifications/:id` / `/read` | 删除单条 / 清理已读 |
| POST | `/api/v1/notifications/:id/accept` / `reject` / `execute` / `cancel` | 可执行提示词操作 |
| GET | `/api/v1/config/work-types` / `tree` | 工作类型目录（任务、模板、消息使用，含绑定统计） |
| POST | `/api/v1/config/work-types` | 新增自定义工作类型 |
| GET/PATCH/DELETE | `/api/v1/config/work-types/:id` | 查看、修改或删除类型；有绑定时删除返回 409 |
| POST | `/api/v1/batch/templates/custom/:id/promote` | 用户模板立即升级为待人工审核的底座模板，不执行 Git |
| POST | `/api/v1/batch/templates/platform/:id/copy` | 底座模板复制为独立用户模板 |
| POST | `/api/v1/batch/templates/platform/:id/review` | 人工设置通过/驳回状态并记录意见，不执行 Git |
| GET | `/api/v1/token-meter/overview` | Token 健康/预算概览 |
| GET | `/api/v1/token-meter/events` | Token observation 事实事件 |
| GET | `/api/v1/token-meter/breakdown` | 按底座/Pack/任务/模块/任务分解；支持 `day`、`limit`、`taskId`、`packId`、`modelId` 过滤 |
| GET | `/api/v1/token-meter/timeseries` | 按北京时间小时聚合趋势 |
| GET | `/api/v1/token-meter/tasks` | 按任务 ID 汇总总量、归因、模块、模型和来源；支持 `day`、`limit`、`taskId`、`packId`、`modelId` 过滤 |
| GET | `/api/v1/token-meter/alerts` | 当前预算提醒（notify-only，带去重键） |
| DELETE | `/api/v1/token-meter/events?beforeDay=YYYY-MM-DD` | 清理指定日期之前的观测事件 |
| GET/PUT | `/api/v1/token-meter/budget` | Token 预算窗口 |
| POST | `/api/v1/token-meter/budget/validate` | 校验预算窗口 |
| GET | `/api/v1/token-meter/budget/audit` | 预算修改审计 |
| GET | `/api/v1/token-meter/provider-quota` | 公司额度适配器快照（不可用时明确返回 unavailable） |
| PUT | `/api/v1/token-meter/provider-quota/snapshot` | 写入外部额度适配器快照（供公司接口桥接） |

静态托管：`bh-web/dist` build 后由同一进程提供 `/`。

### PATCH body

```json
{
  "summary": "一句话现状",
  "next": "接下来做什么",
  "native_hint": ["../design-docs/.../plan.md"]
}
```

真源库：`.opencode/lib/bh-topic-contract-lib.js` · `bh-topic-progress-lib.js`

### 消息写入格式

首版只需选择两种格式之一；消息中心只按阅读状态和消息格式筛选，工作 `type` 是可选的后台关联字段。

普通消息：

```json
{
  "messageKind": "notification",
  "title": "底座维护完成",
  "content": "本次检查已完成。",
  "type": "system-maintenance"
}
```

可执行提示词：

```json
{
  "messageKind": "executable-prompt",
  "title": "请确认执行",
  "content": "请运行一次底座健康检查。",
  "metadata": { "prompt": "请运行一次底座健康检查。" }
}
```

可执行消息点击“接受”会复用现有提示词任务，默认十分钟后执行；“立即执行”只进入现有触发队列并保持一次性语义。历史 `digest`、`insight`、`approval` 等旧值读取时兼容为普通消息，不会被页面筛选丢失。

### 模板与任务管理范围

模板底层结构统一，管理字段单独表达：`scope=user|base`、`distribution=local|git`、`reviewStatus=none|pending|rejected|published`、`sourceTemplateId`、`lineageId` 和 `visibility`。用户模板点击“升级为底座模板”后立即生成 `pending` 候选，原模板和已有任务保留；维护者检查后手工提交 Git，系统不自动执行 Git。

任务列表默认只返回用户任务；传 `includeBase=true` 或 `scope=base` 才返回底座维护任务。底座任务暂停、删除和批量删除必须携带 `confirmBaseImpact: true` 及非空 `reason`，否则返回 `base_job_confirmation_required`。确认后的停用会写入 `disableAudit`，删除会追加到 `control/batch/maintenance-audit.json`。

## 验证

```bash
node tools/bh-console-api/test-topics-api.mjs
node tools/bh-console-api/test-batch-api.mjs
node verification/scripts/test-batch-jobs-lib.mjs
```

## 相关

- 设计：[`design-blend-heart/specs/2026-08-06-控制台与跑批-design.md`](../../design-blend-heart/specs/2026-08-06-控制台与跑批-design.md)
- IA Demo：[`design-blend-heart/batch-redesign/bh-console-ia-demo.html`](../../design-blend-heart/batch-redesign/bh-console-ia-demo.html)
