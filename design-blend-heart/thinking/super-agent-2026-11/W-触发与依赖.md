# W · 触发与依赖：节点不是定时任务

> 2026-11-24 · 回应「有了外层 DAG，节点就不能按时间触发了」
> 结论：**对。节点的时间是「不早于」约束，不是独立 cron；cron 只应存在于 Mission 层。**

---

## 1. 先承认矛盾

之前的 Demo 里，节点详情还留着「cron / 保存定时」，这是从 BH job 模板直接搬过来的，和 Mission 的 DAG 控制冲突：

- 如果节点自己 cron，它可以在依赖没完成时被触发；
- 可以重复触发，绕过 Mission 的 attempt / 审批 / 预算；
- 两个调度者（cron + Mission tick）同时派工；
- Mission 记录和实际 run 对不上。

**这是设计错误，不是展示问题。**

---

## 2. 两个概念必须分开

| | 计划时刻（not-before） | 定时触发（cron） |
|---|---|---|
| 含义 | 不早于这个时间开始 | 到这个时间自动跑 |
| 谁决定 | Mission 派工时判断 | 调度器独立判断 |
| 能否绕过依赖 | 不能 | 能 |
| 是否重复 | 一次 | 周期性 |
| 归属 | 节点/计划 | Mission 或独立 job |

**Mission 节点只应该有 not-before，不应该有 cron。**

---

## 3. 正确的触发模型

```text
Mission tick
  ├─ 到点了吗？           now >= node.notBefore
  ├─ 依赖完成了吗？       all deps.state == done
  ├─ 人工批了吗？         approval == passed
  ├─ 预算够吗？           tokens < budget
  └─ 都满足 → 触发一次 run
```

节点状态：

```text
scheduled（未到点）
  → pending（到点，但等依赖/审批）
  → running
  → awaiting / done / failed
```

- 到点但依赖没完成：等依赖，不触发；
- 依赖完成但没到点：等到点；
- 错过窗口：按 `missedSlot = run-late / skip / ask` 处理；
- 任何节点都不被自己的 cron 触发。

---

## 4. BH 里怎么落

Mission 节点仍然是普通 job，但：

- **不写 `schedule`**；
- `runOnce: true`；
- `closeJobOnSuccess: true`；
- 由 Mission 在满足条件时调用 run（或创建 job 后立即触发）；
- job 可以手动单跑，这是人的操作，不是 cron；
- Mission 自己是唯一有 schedule 的（整体几点启动），或者纯手动。

```yaml
- id: job-pay-v2-design
  kind: workflow
  packId: superpowers
  topicId: pay-v2-design-t...
  # 由 Mission 依赖 + 不早于时刻触发；不要单独加 cron
  runOnce: true
  closeJobOnSuccess: true
  sessionMode: new
```

---

## 5. 什么情况才需要 cron

- **Mission 整体定时**：每周一 9 点启动一次迁移检查；
- **独立 job**：不属于任何 Mission 的日常任务；
- **监控/轮询**：这应该是 Source / Monitor，不是 DAG 节点。

如果一个 DAG 节点需要「每小时跑一次」，它大概率不是节点，而是一个监控源。

---

## 6. Demo 已改

- 节点详情「定时与模板」改为 **「触发方式」**：
  - 由融融在依赖满足、且不早于计划时刻时派工；
  - 节点不单独 cron；
  - 计划时刻 = 不早于；
  - job 片段不再包含 `schedule`，改为 `runOnce: true`。
- Mission 概览「多任务调度」改为：
  - Mission 可整体定时启动；
  - 节点只写「依赖 + 不早于时刻」。
- BH 兼容文案改为「单跑、手动触发」，不再说「按 cron 跑」。

---

## 7. 测试

- `jobYaml` 不再包含 `schedule:`，包含 `runOnce: true`；
- BH 契约测试同样断言「不单独定时」；
- 调度测试仍然验证：1 点前不派工、2 点设计、3 点实现。

---

## 8. 一句话

> **时间只是「不早于」，触发权在 Mission。**
> 节点一旦自己 cron，DAG 就不再是 DAG。
