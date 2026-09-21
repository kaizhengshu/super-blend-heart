# 2026-08-24 · OpenCode HTTP 路由教训：v2 优先

## 现象

1. 批跑 `job-joqhwt` 多次 `status=incomplete error=empty_idle`（run-20260824-094456 / 100839）：
   执行 Agent 会话无正文、无工具、无在途，180s 后被 supervisor 杀掉。
2. 修复跑批后，控制台「实时 Agent 回复」页面不展示聊天记录。

## 根因（同源）

opencode 1.18.19（托管 serve 实例）的旧路由有缺陷，v2 路由正常：

| 旧路由（有缺陷） | 缺陷 | v2 路由（正常） |
|------------------|------|------------------|
| `POST /api/session/:id/prompt` | 无视 body/agent/config 一切模型配置，新会话一律解析到 `opencode/x-preview-f-free`，瞬时空完成（0 token、finish=unknown） | `POST /session/:id/prompt_async`（204 受理，按配置解析 `deepseek/deepseek-v4-flash`） |
| `GET /api/session/:id/message` | 只回部分消息（成功 run 会话仅 1 条 agent-switched，user/assistant 正文全丢） | `GET /session/:id/message`（完整 `[{info, parts}]`，含 role/modelID/finish/time） |

同一个旧路由家族，发送链和展示链各踩一次：

- 发送链：批跑 `postUserMessage` 第一优先用旧 `/prompt`，200 受理但回合空完成 → `empty_idle`；
- 展示链：console-api 的 `agent-messages` SSE 端点第一优先用旧 `/message`，拿不到正文 → 页面空白。

## 修复

- `tools/bh-batch-runner/opencode.mjs`：
  - `postUserMessage`：`/session/:id/prompt_async` 优先，旧 `/api/session/:id/prompt` 降为兜底；
  - `fetchSessionMessages`：`/session/:id/message`（v2）优先，旧路由兜底。
- `tools/bh-console-api/index.mjs`：`agent-messages` SSE 端点同样 v2 优先。
- `tools/bh-batch-runner/opencode-message-lib.mjs`：`agentReplyRows` 消息 id 兼容 v2 的 `info.id`。

验证：`run-20260824-102950-9b97ff` success（117s，融融验收）；SSE 端点返回完整 13 行聊天记录。

## 防复发

- AI 规则：`.cursor/rules/opencode-http-v2-first.mdc`；
- 回归测试：`blend-heart/verification/scripts/test-opencode-v2-route-preference.mjs`（静态检查路由顺序）。

## 排查心法

「Agent 静默 / 无输出 / 页面空白」先分清**发送链**与**展示/监督链**——两条链可能踩同一组旧路由。
用 `GET /session/:id/message` 与 `GET /api/session/:id/message` 直接对比返回即可快速定位。
