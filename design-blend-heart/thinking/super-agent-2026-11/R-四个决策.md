# R · 四个决策：反向入口、值守频率、单跑归属、关闭策略

> 2026-11-23 · 用户授权我定，这里记录选择与理由
> 结论：**徽标优先不新增导航；60 秒 tick + 事件唤醒；单跑只记录不自动推进；按计划终态关闭。**

---

## 1. 反向入口：徽标优先，Mission 列表后置

### 决定

- 在 BH 现有页面加 **「所属 Mission」徽标**：
  - 我的任务 · 任务详情；
  - 执行历史 · 运行详情；
  - 研发任务 · 题详情。
- 点击徽标 → `/missions/<missionId>`。
- Mission 列表先做成 **「我的任务」下的一个筛选/页签**，不新增一级导航；Dashboard 加一张「融融值守」卡。
- 等 Mission 数量稳定后，再考虑独立一级入口。

### 理由

- 用户已经在「我的任务 / 研发任务」里工作，徽标是**就地上下文**，不需要先学一个新导航；
- 新一级导航会暗示「Mission 是另一套系统」，与「节点就是普通 job」的兼容目标冲突；
- 列表页先寄生，验证使用频率后再升级。

### 落地需要

- job / run / topic 增加 `missionId`（可选）；
- 新路由 `/missions/:id`；
- 新 API `GET /missions/:id`；
- 老记录没有 `missionId` → 不显示徽标，零影响。

---

## 2. 值守频率：60 秒 tick + 事件唤醒

### 决定

- `missionTick` 作为一条普通 job，由现有 scheduler **每 60 秒**触发一次；
- 同时接 **事件唤醒**：run 完成/失败、审批提交、Attention 变化时立即唤醒一次；
- 没有活跃 Mission 时 tick 空转直接返回，不写事件、不占资源；
- 不新起守护进程，不 busy-poll。

### 理由

- BH 的 cron/调度粒度是分钟级，60 秒与现有系统一致；
- 30 秒/5 秒会增加无意义的 DB 与锁竞争，而计划本身就是「几点」；
- 事件唤醒解决「审批后要等 60 秒才解锁」的延迟；
- 60 秒也是故障兜底：即使事件丢了，下一分钟会自愈。

### 落地需要

- scheduler 注册 `missionTick` 或复用现有 tick 循环；
- run 完成/失败/审批事件发到内部队列；
- tick 幂等键：`missionId + nodeId + attempt`；
- 记录 `lastCheck / nextCheck`，看板可显示「值守中」。

---

## 3. 单跑归属：记录，但不自动推进

### 决定

- 人在「我的任务」里单独运行一个带 `missionId` 的节点：
  - 照常产生 run；
  - run 标 `source: "manual"`，并带 `missionId / nodeId`；
  - **只写入该节点的上下文记录（候选证据），不改变节点状态、不解锁下游**；
- Mission 看板出现「手动运行待采纳」，人点「采纳」才把它当作该节点的一次有效结果；
- 默认策略 `manualRunPolicy: "record"`；需要自动采纳的 Mission 可配 `"adopt"`。

### 理由

- 单跑经常是调试/试验，自动解锁下游会把生产路径带偏；
- 控制面单写者：节点状态只能由 Mission tick 改，不能被一次手动 run 直接改；
- 保留证据，不浪费这次运行；
- 与「节点就是普通 job」兼容：单跑本身完全正常，只是 Mission 不自动认账。

### 落地需要

- run 增加 `source`、`missionId`、`nodeId`；
- Mission 增加 `manualRuns` 列表与「采纳」动作；
- 采纳后写节点记录，再走正常解锁。

---

## 4. 关闭策略：按计划终态关闭

### 决定

| 场景 | 行为 |
|---|---|
| **计划成功收口** | Mission → succeeded；停止 tick；Mission 创建的 child jobs 关闭/禁用（不删除）；独立 job 不动 |
| **人主动关闭** | 停止未来派工；`scheduled / pending` 节点 → cancelled；**运行中的 run 先跑完并交报告**；Mission → cancelled；Mission 创建的 job 禁用 |
| **失败耗尽** | Mission → failed；停止 tick；保留记录；人可 resume/replan |
| **部分完成** | 不自动关闭；留在 waiting/blocked，等人决定 |

- **永不删除记录**：context、events、checkpoint、reports 都保留；
- **只关自己创建的 job**：`createdBy: "mission:<id>"` 的才禁用；用户原有的独立 job 不动；
- **关闭不是杀进程**：运行中的 run 允许自然结束，避免半成品；要立即停，走 run cancel。

### 理由

- 「按规划计划」意味着关闭由计划的终态或人的显式动作触发，不因为某个节点失败就整体关；
- 先让运行中的任务跑完，避免产生半成品与孤儿；
- 区分 ownership，避免误伤用户手工创建的任务；
- 记录保留，才能复盘与再规划。

### 落地需要

- job 增加 `createdBy`、`missionId`；
- Mission 增加 `close(reason)`：改状态、取消未派工节点、禁用 owned jobs；
- 关闭事件写 events，看板显示「已关闭 · 原因」。

---

## 5. 对 DEMO 的影响

- Mission 场景已写死策略字段：
  - `tickSec: 60`
  - `manualRunPolicy: "record"`
  - `closePolicy: "on-plan"`
- Mission 概览「闭环与跳转」展示：值守 1 分钟、单跑只记录、按计划终态关闭。
- 真正的 `close()`、`manualRuns`、事件唤醒尚未接，属于下一步控制面代码。

---

## 6. 一句话

> **入口寄生在现有页面，值守寄生在现有 scheduler，单跑只记账不抢权，关闭按计划终态且只关自己创建的任务。**
> 四条都指向同一个原则：Mission 是协调层，不是第二套系统。
