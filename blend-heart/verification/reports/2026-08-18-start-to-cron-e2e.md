# 开题 → 设计文档终止 → 控制台定时任务 实机

- 时间：2026-08-18
- 控制台：http://127.0.0.1:8787（BH_BATCH_STUB=0）
- 题名：全流程演练0818
- task_id：全流程演练0818-t20260818-9109
- job_id：job-nl4juc（workflow 续跑，cron `0 4 * * *`）
- 成功 run：run-20260818-133537-595f26

## 结论

设计收口之后，控制台「加入定时」等价路径（POST `/api/v1/batch/jobs` + 立即执行）可以跑完。HTTP `/bh-start-topic` 向导仍弹不出来，本题用向导第二轮同一后端 `initTopic` 建题。过程中修了三处会让这条路径在实机上断掉的问题。

## 场景表

| ID | 步骤 | 预定 | 实际 | 符合 | 备注 |
|----|------|------|------|------|------|
| H0 | 控制台健康 | 8787 实连 OpenCode | stub=false，managed serve | 是 | |
| S2 | `/bh-start-topic` | 口播 + 向导 question | spoken=false，无 question | 否 | 已知 HTTP 缺口，未在本轮再改向导 |
| S3 | 建题 | initTopic + seed | `全流程演练0818-t20260818-9109` seeded=6 | 是 | 向导第二轮同一后端 |
| D1 | 门禁 approve | 按题名能解析 task_id 目录 | 修复前 G01；修复后 ok | 是 | 见修复 1 |
| D2 | 设计终止 | stage=approved 且 `--stage start` 过 | 过 | 是 | |
| C1 | 控制台建定时任务 | workflow + continue + topicId + cron | job-nl4juc 201 | 是 | |
| C2 | 立即执行 | POST /run → running | 202 + startedRuns | 是 | 不等到 04:00 |
| R1 | 心跳写索引 | 不应打断 run | 修复前 UNKNOWN open runs-index.json | 是 | 见修复 2 |
| R2 | 提示词进会话 | 用户消息可见 | 修复前空会话 empty_idle | 是 | 见修复 3 |
| R3 | 工具无正文 | 应能 L1 问完成 | 修复前 empty_idle；修复后 success | 是 | 见修复 4 |
| C3 | 跑完 | run status=success | success，约 113s | 是 | |
| C4 | 收口产物 | DESIGN_CLOSED.md | 「设计文档已终止」；plan 待办已勾 | 是 | |

## 发现问题与修复

1. **门禁按人读题名找不到题**  
   `createTopicStageManager.resolveTopic` 把题名当成目录名。`initTopic` 的目录是 `task_id`。`bh-topic-gate --topic 全流程演练0818` 报 G01。  
   修复：改用已有的 `findTopicDirectory`（题名 / task_id / 目录名）。

2. **心跳写 `runs-index.json` 把整次跑批打成 error**  
   Windows 上并发 `writeFileSync` 出现 `UNKNOWN: unknown error, open '...runs-index.json'`。心跳本不该改索引。  
   修复：原子写 + 重试；`touchHeartbeat` 只改 run JSON；心跳失败不再抛死 runner。

3. **POST `/prompt` 报了 200，会话里却没有用户消息**  
   8s abort + 不核对落地。  
   修复：建会话优先 `/api/session`；头返回后不再 abort；等到消息列表出现用户 prompt 再认为发送成功，否则重试。

4. **Agent 只调工具、不打字 → `empty_idle`**  
   完成检测只认 `type:text`。本题 Agent 用 `write` 写了 `DESIGN_CLOSED.md`，runner 仍判「尚无文字」。  
   修复：工具指纹计入活动；已完成工具且空闲时发 L1 完成询问。实机日志：`已落盘工具但无正文，改为询问是否完成` → `系统确认已完成`。

## 成功 run 摘录

- 控制台：`/batch/runs/run-20260818-133537-595f26`
- 产物：`../design-docs/bh-dev-assist/全流程演练0818-t20260818-9109/DESIGN_CLOSED.md`
- `topic-progress.md`：summary=设计文档已终止，next=等人开工
- 续跑 job 默认不关（`continue: true`），「跑完」指这一次 run success，不是关掉定时任务。

## 未关项

HTTP `/bh-start-topic` 在 `opencode serve` 上仍达不到「贴基座待命 + 弹出 question」。人在 Zen TUI 打斜杠与 HTTP 不是同一条钩子。记录见 `2026-08-18-start-topic-matrix.md`。
