# 控制台定时 Pack 任务：关融融 / 开融融 实机

- 时间：2026-08-18
- 控制台：http://127.0.0.1:8787（BH_BATCH_STUB=0）
- OpenCode：managed serve `:56049`
- Pack：`bh-dev-assist`（新建页默认；研发Id 留空 = 新 Pack 任务，不绑题）

## 结论

两条「类型=Pack 任务（kind=workflow）、一次性、立即执行」链路都跑通。装载走 Pack 环境（不是开题引导），收工路径按开关分叉正确：

- **关融融**：idle → L1 问询 → `success`，`supervisorVerified` 为空，任务关闭。
- **开融融**：idle → 交给融融 → `success` 且 `supervisorVerified=true`，`source=llm`，任务关闭。

## 场景表

| ID | 步骤 | 预定 | 实际 | 符合 |
|----|------|------|------|------|
| P0 | 控制台健康 | 8787 实连 OpenCode | stub=false | 是 |
| L1 | 关融融建任务 | 新建页默认 Pack 任务，supervisor 关 | `job-x1hbxk` 控制台Pack L1 0818，kind=workflow，packId=bh-dev-assist | 是 |
| L2 | 关融融立即执行 | 表格点「立即执行」 | `run-20260818-140018-328b9f` | 是 |
| L3 | Pack 装载 | 日志 Pack=bh-dev-assist，入口 bh-dev-assist | 会话已就绪：bh-dev-assist · Pack bh-dev-assist | 是 |
| L4 | 关融融 idle | 「执行已空闲」+「系统确认已完成」；无「融融监看」 | 第 1 次询问后确认 | 是 |
| L5 | 关融融收口 | success，verified 空，job 关 | `supervisorVerified=null`，`enabled:false` | 是 |
| R1 | 开融融建任务 | 同一新建页，打开「融融监看」 | `job-pbytor` 控制台Pack融融0818，supervisor.enabled=true | 是 |
| R2 | 开融融立即执行 | 表格点「立即执行」 | `run-20260818-140415-920ea6` | 是 |
| R3 | Pack 装载 | 同 L3 | Pack=bh-dev-assist | 是 |
| R4 | 开融融 idle | 「融融监看」；无 L1「执行已空闲」 | 已接手 / 已验收第 1 轮 | 是 |
| R5 | 开融融验收 | verified=true，source=llm | `action=verified source=llm round=1/5` | 是 |
| R6 | 开融融收口 | success，job 关 | `enabled:false`，`completionRunId` 对上 | 是 |
| U1 | 执行详情双 AI | 可见对话 | 执行 Agent + 融融两条都在 | 是 |

## 成功 run

### 关融融 L1

- job：`job-x1hbxk`
- run：`run-20260818-140018-328b9f`（约 59s）
- 日志：`装载：Pack=bh-dev-assist` → `执行已空闲，第 1 次询问是否完成` → `系统确认已完成（第 1 次询问）`
- 控制台：`/batch/runs/run-20260818-140018-328b9f`

### 开融融

- job：`job-pbytor`
- run：`run-20260818-140415-920ea6`（约 92s）
- 日志：`装载：Pack=bh-dev-assist` → `融融监看：已接手` → `融融监看：已验收（第 1 轮）`
- 对话：`bh-agent/dialogues/run-20260818-140415-920ea6.md`
- 控制台：`/batch/runs/run-20260818-140415-920ea6`

## 未关项

- 本轮测的是「新 Pack 任务」（研发Id 留空），不是绑题续跑。续跑路径见 `2026-08-18-start-to-cron-e2e.md`。
- 列表 GET `/api/v1/batch/jobs` 偶发约 50s 才返回，不阻断跑批。
