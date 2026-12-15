# Q · 兼容与闭环：节点是普通任务，融融全天值守，看板与 BH 双向跳转

> 2026-11-23 · 记录「任务节点与 BH 流程不冲突 / 全天监控 / 快速跳转 / 闭环」的要求与落地

---

## 1. 三条要求，翻成设计约束

1. **任务节点 = 普通 BH 任务**
   - 一个节点在 BH 里就是一条普通 `workflow / prompt / script` job；
   - 单跑、按 cron 跑、看执行历史，和现有流程完全一样；
   - Mission 只是额外协调层，关掉它，旧流程零影响。

2. **融融全天监控**
   - 不是再起一个守护进程，而是由 BH 现有 scheduler 驱动 `missionTick`；
   - 看时间、依赖、卡壳、预算、审批、失败；
   - 不需要人时保持安静；需要人时进收件箱。

3. **看板 ↔ BH 页面快速跳转**
   - Mission 看板点节点 → 题详情 / 任务编辑 / 执行历史；
   - BH 页面显示「所属 Mission」→ 跳回看板；
   - 用稳定的 `missionId / nodeId / jobId / topicId` 串联。

---

## 2. 兼容契约：怎么做到「不影响以前」

| 层 | 以前 | 加了 Mission 之后 |
|---|---|---|
| job | 普通 job | 同一条 job，多了可选的 `missionId` / `nodeId` 字段 |
| 调度 | cron / 手动 | 完全不变；Mission 到点也是走同一条 job |
| run | 普通 run | 同一条 run，多了 `missionId` / `nodeId` 归因 |
| 题 | task-topic + progress | 不变；workflow 节点照常开题 |
| 融融监看 | per-run | 不变；Mission 层只看整体，不重复审 |
| 通知/交付 | per-run | 不变；Mission 收口是额外一条汇总 |
| 老代码 | 不认识新字段 | 忽略即可；老 job 没有 missionId 也能跑 |

**关键：Mission 不是新的执行路径。**
节点派工最终仍然落到 `upsertJob` → scheduler → run；Mission 只负责「什么时候、按什么依赖、要不要人批」。

### 单跑一个节点

- 在 BH 的「我的任务」里直接点运行：和普通任务一模一样；
- 它不知道 Mission 也没关系；
- 如果它带 `missionId`，Mission 只是收到一条报告，不会阻止单跑。

---

## 3. 全天值守：scheduler tick，不是第二个进程

```text
BH scheduler（唯一调度者）
  └─ missionTick（每分钟/每次 tick）
       ├─ 到点了吗？
       ├─ 依赖满足吗？
       ├─ 有卡壳/失败/超预算吗？
       ├─ 有人待办吗？
       └─ 写 Mission 记录 + 事件；需要人 → 收件箱
```

规则：

- **不新起守护进程**：避免两个调度者、两个写者；
- **tick 幂等**：`missionId + nodeId + attempt` 防重；
- **安静优先**：没有需要人处理的事，不打扰；
- **可恢复**：状态在 `context.json` / `checkpoint`，重启继续；
- **监看分层**：per-run 融融监看照旧；Mission 层只做整体验收与升级。

---

## 4. 快速跳转：两边的深链

| 从 | 到 | 链接 |
|---|---|---|
| Mission 节点 | 题详情 | `/pack/topics/<task_id>` |
| Mission 节点 | 任务编辑 | `/batch/jobs/<job_id>/edit` |
| Mission 节点 | 执行历史 | `/batch/runs?jobId=<job_id>&topicId=<task_id>` |
| Mission 概览 | 研发任务 | `/pack/topics` |
| Mission 概览 | 我的任务 | `/batch/jobs` |
| Mission 概览 | 执行历史 | `/batch/runs` |
| Mission 概览 | 融融监看 | `/batch/supervisor` |
| BH 任务/题 | 所属 Mission | `/missions/<mission_id>`（待新增） |

要让反向跳转成立，BH 的 job/run 上需要带：

- `missionId`
- `nodeId`
- 可选 `parentTopicId`

老 job 没有这些字段 → 不显示 Mission 徽标，零影响。

---

## 5. 闭环

```text
监控（tick）
  → 到点/依赖满足
  → 派工（普通 job）
  → run 执行
  → 报告 + 证据
  → 融融判断：继续 / 等审批 / 重试 / 升级
  → 更新 Mission 记录
  → 收口 + 归档 + 模板候选
  → 下一轮监控
```

闭环的关键不是「自动跑完」，而是：

- 每一步都有记录；
- 需要人时停得下来；
- 人处理完能接着跑；
- 跑完能沉淀。

---

## 6. DEMO 里已经加了什么

- 节点详情新增 **「BH 兼容」**：说明它是普通 job，并给出「题详情 / 任务编辑 / 执行历史」深链。
- Mission 概览新增 **「闭环与跳转」**：值守模式、检查次数、在盯节点、待办数，以及研发任务/我的任务/执行历史/融融监看入口。
- 计划线标题显示 **「值守中」**。
- 引擎新增 `monitorInfo()`：tick 次数、上次/下次检查、在盯、待办。
- 引擎新增 `bhLinks(node)`：生成题/任务/执行历史深链。

---

## 7. 测试

```text
engine tests : 20 passed
bh matrix   : 40/40 cases passed
bh contract : 6 checks passed
ui smoke    : all ui checks passed
```

覆盖：值守 tick、`bhLinks` 题/任务/执行历史、节点详情 BH 兼容区、跳转链接存在。

---

## 8. 还需要你定的

1. **Mission 反向入口**：BH 任务/题页面加「所属 Mission」徽标，还是单独一个 Mission 列表页？
2. **值守频率**：`missionTick` 每分钟一次，还是事件驱动（有变更才 tick）？
3. **单跑归属**：带 `missionId` 的节点被人在「我的任务」单独跑，Mission 要不要记录这次 run？
4. **关闭 Mission**：关掉 Mission 后，已排期的节点是否继续按 job 的 cron 跑，还是一起停？
