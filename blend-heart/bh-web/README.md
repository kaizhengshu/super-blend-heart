# bh-web · 控制台（对齐 Demo 定稿 v1）

Vue 3 + Vite + Element Plus。侧栏：**做事**（研发任务 / 定时任务）· **设置** · **帮助**。

## 开发

一键（前端 dist + API + 进程内调度）：

```bat
cd blend-heart
.\start-bh-web.bat              # 控制台网页 + 打开 http://127.0.0.1:8787（实连模式）
```

分终端：

```bash
# 终端 1 · API
cd blend-heart && node tools/bh-console-api/index.mjs
# 默认实连；需要模拟演示时：set BH_BATCH_STUB=1 && node tools/bh-console-api/index.mjs

# 终端 2 · 前端（proxy → 8787）
cd blend-heart/bh-web && npm install && npm run dev
```

打开 http://127.0.0.1:5173

## 生产托管

```bash
cd blend-heart/bh-web && npm run build
cd .. && node tools/bh-console-api/index.mjs
# 默认实连；需要模拟演示时加 BH_BATCH_STUB=1
# 打开 http://127.0.0.1:8787/
```

## 路由（19 页）

| 路径 | 页面 |
|------|------|
| `/pack/topics` | 研发任务列表 |
| `/pack/topics/:id` | 研发详情（定时续跑 + 文件树） |
| `/batch/templates` | 任务模板 |
| `/batch/templates/:id` | 模板详情 |
| `/batch/templates/:id/edit` | 编辑模板 |
| `/batch/jobs` | 我的任务 |
| `/batch/jobs/:id/edit` | 编辑任务 |
| `/batch/runs` | 执行历史 |
| `/batch/runs/:id` | 执行详情 |
| `/config/packs` | Pack 列表 |
| `/config/packs/:id` | Pack 详情 |
| `/config/load` | 加载配置 |
| `/config/skills` | Skills 目录 |
| `/config/platform` | 平台能力 |
| `/config/systems` | 系统仓库 |
| `/config/doctor` | 健康检查 |
| `/help/usage` | 使用说明 |
| `/help/arch` | 架构图 |

## 验收

```bash
cd blend-heart
node verification/scripts/test-p5-console-e2e.mjs
node verification/scripts/test-p6-console-api.mjs
node verification/scripts/test-p6-full-workflow.mjs
cd bh-web && npm run build && cd ..
node verification/scripts/test-p6-web-e2e.mjs
```

跑批引擎：`bh-console-api` 进程内已后台 tick；也可单独 `node tools/bh-scheduler/index.mjs --loop`。一键启动见仓库根 `start-bh-web.bat`。
