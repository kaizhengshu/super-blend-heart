# bh-console-api

blend-heart 控制台薄 BFF（P0 起步 · 研发任务）。

## 启动

一键（构建/托管前端 + 本进程调度）：

```powershell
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
| POST | `/api/v1/batch/jobs/:id/run` | 立即跑（stub → runs SSOT） |
| GET | `/api/v1/batch/runs` | 执行历史 |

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

## 验证

```bash
node tools/bh-console-api/test-topics-api.mjs
node tools/bh-console-api/test-batch-api.mjs
node verification/scripts/test-batch-jobs-lib.mjs
```

## 相关

- 设计：[`design-blend-heart/specs/2026-08-06-控制台与跑批-design.md`](../../design-blend-heart/specs/2026-08-06-控制台与跑批-design.md)
- IA Demo：[`design-blend-heart/batch-redesign/bh-console-ia-demo.html`](../../design-blend-heart/batch-redesign/bh-console-ia-demo.html)
