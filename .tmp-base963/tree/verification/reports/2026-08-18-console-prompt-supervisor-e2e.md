# 控制台定时提示词：关融融 / 开融融 实机

- 时间：2026-08-18
- 控制台：http://127.0.0.1:8787（BH_BATCH_STUB=0）
- OpenCode：managed serve `:56049`

## 结论

两条「类型=提示词、一次性、立即执行」链路都跑通，收工路径按开关分叉正确：

- **关融融**：idle → L1 问询 → `success`，`supervisorVerified` 为空，任务关闭。
- **开融融**：idle → 交给融融 → `success` 且 `supervisorVerified=true`，`source=llm`，任务关闭。

## 场景表

| ID | 步骤 | 预定 | 实际 | 符合 |
|----|------|------|------|------|
| P0 | 控制台健康 | 8787 实连 OpenCode | stub=false | 是 |
| L1 | 关融融建任务 | kind=prompt，supervisor.off，continue=false | `job-oiqhos` 控制台L1提示词0818 | 是 |
| L2 | 关融融立即执行 | 表格点「立即执行」 | `run-20260818-134909-0cb312` | 是 |
| L3 | 关融融 idle | 日志「执行已空闲」+「系统确认已完成」；无「融融监看」 | 第 1 次询问后确认 | 是 |
| L4 | 关融融收口 | success，verified 空，job 关 | `supervisorVerified=null`，`enabled:false`，`completionRunId` 对上 | 是 |
| R1 | 开融融建任务 | kind=prompt，supervisor.on | `job-fmmek4` 控制台融融提示词0818 | 是 |
| R2 | 开融融立即执行 | 表格点「立即执行」 | `run-20260818-135033-d6a954` | 是 |
| R3 | 开融融 idle | 日志「融融监看」；无 L1「执行已空闲」 | 已接手 / 已验收第 1 轮 | 是 |
| R4 | 开融融验收 | verified=true，source=llm | 对话 `action=verified source=llm round=1/5` | 是 |
| R5 | 开融融收口 | success，job 关 | `enabled:false`，`completionRunId` 对上 | 是 |
| U1 | 执行详情双 AI | 刷新后可见对话 | 首屏加载瞬间可能空；刷新后两条消息都在 | 是 |

## 发现问题与修复

1. **融融盯场说明被截成半句**  
   `bh-agent/control/companion.yaml` 的 `batch_supervisor.instruction` 只剩约 20 字「根据【执行 Agent 最新回复】，对照」。`normalizeSupervisorInstruction` 只在空串时回退默认。  
   修复：把 yaml 写回完整默认（含 verified / needs_user 等 action）；若盘上是默认文案的过短前缀则自动还原。`test-companion-agent.mjs` 增加用例。

## 成功 run

### 关融融 L1

- job：`job-oiqhos`
- run：`run-20260818-134909-0cb312`（约 43s）
- 日志：`执行已空闲，第 1 次询问是否完成` → `系统确认已完成（第 1 次询问）`
- 控制台：`/batch/runs/run-20260818-134909-0cb312`

### 开融融

- job：`job-fmmek4`
- run：`run-20260818-135033-d6a954`（约 52s）
- 日志：`融融监看：已接手` → `融融监看：已验收（第 1 轮）`
- 对话：`bh-agent/dialogues/run-20260818-135033-d6a954.md`
- 控制台：`/batch/runs/run-20260818-135033-d6a954`

## 未关项

- 新建任务页 Element Plus「类型」下拉会被 overlay 挡住；本轮建任务走同一 POST `/api/v1/batch/jobs`，立即执行仍在页面表格点。
- 提示词任务装载日志写「无 Pack（开题引导）；入口 bh-welcome」，实际会话是 `build`，功能正常，文案易误解。
