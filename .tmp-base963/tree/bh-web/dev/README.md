# 开发者中心（`bh-web/dev/`）

独立 blank 窗口应用，入口：`http://127.0.0.1:5173/dev.html`。

**铁律**：dev = 旁路只读望远镜。关闭窗口或 `BH_CONSOLE_DEV=0` 时，底座（runner / scheduler / 融融 / 主 Console）行为与从未做过 dev **完全一致**。

## 做什么

| 监控器 | 路由 | API |
|--------|------|-----|
| 双 AI 对话 | `#/monitor/dual-ai?runId=` | `GET /api/v1/dev/runs/:id/live/stream` |
| Run 日志 | `#/monitor/run-log?runId=` | `GET /api/v1/dev/runs/:id/log/stream` |
| Scheduler（占位） | `#/monitor/scheduler` | `GET /api/v1/dev/scheduler/snapshot` |
| OpenCode（占位） | `#/monitor/opencode` | `GET /api/v1/dev/opencode/snapshot` |

Hub 最近 Run 记在 `localStorage` 键 `bh-dev-recent-runs`（仅本应用）。

## 不做

- 不 POST 改 jobs / run / control
- 不启停 runner / scheduler / OpenCode
- 关窗不断 heartbeat、不 cancel run
- 主 Console（`src/`）不得 import 本目录

## 关闭 dev API

启动 Console API 时设 `BH_CONSOLE_DEV=0` → `/api/v1/dev/*` 为 404。
