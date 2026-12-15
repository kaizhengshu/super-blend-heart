# T · 异常场景全盘检查与补充设计

> 2026-11-24 · 对 BH + Mission + 融融 的异常处理做一次全盘盘点
> 结论：**BH 单任务层的异常覆盖已经不错；缺口集中在「跨任务协调层」和「部分副作用/状态一致性」。**

---

## 0. 先给结论

### 已经覆盖得不错的

- 单任务 run 的失败、超时、取消、未完成、提问、监看驳回/耗尽、孤儿、各类跳过；
- 题契约缺失/非法、题被占用、续跑唯一性；
- 全局/Pack/题/job 四级锁；
- 写范围冲突串行；
- 演示层：失败重试、卡壳五种处理、人工验收、到点调度。

### 主要缺口

1. **Mission 层没有超时/预算硬停/毒任务隔离**；
2. **部分副作用没有补偿/对账**（PR 已开、文件已写、通知已发）；
3. **审批没有 SLA/超时升级**；
4. **到点但依赖未满足没有明确策略**（补跑/跳过/询问）；
5. **关闭/取消没有完整语义**（运行中、已排期、owned jobs）；
6. **tick 幂等/重启对账/事件重复**没有写死；
7. **误报完成**（模型自报成功但证据不足）；
8. **外部内容注入/越权**没有跨任务层的统一拦截；
9. **通知风暴/注意力过载**没有限流；
10. **时钟漂移/错过窗口**没有检测。

---

## 1. 异常分类（先分类，再定策略）

| 类别 | 例子 | 默认策略 |
|---|---|---|
| **瞬时基础设施** | 网络抖动、模型 429、OpenCode 暂不可用 | 退避重试，有上限 |
| **永久任务错误** | 契约非法、脚本语法错、权限拒绝 | 失败，不重试；挂起下游 |
| **授权/策略** | 越权写、审批缺失、策略版本变化 | 停止，进 Attention |
| **歧义** | 需求不清、多个可选方案 | 派工前提问，不猜 |
| **部分副作用** | PR 已开、文件已写、通知已发 | 先补偿/对账，再决定重试 |
| **数据损坏** | progress 损坏、checkpoint 损坏 | 隔离，恢复上一检查点 |
| **安全** | 注入、越权工具、密钥泄漏 | 阻断 + 审计 + 人 |

**关键原则：不是所有失败都重试。先判类，再决定重试/补偿/隔离/上报。**

---

## 2. 全盘矩阵

### A. 输入与准入

| 场景 | 当前处理 | 缺口 | 补充设计 |
|---|---|---|---|
| 重复触发（同一事件两次） | BH Trigger 幂等（同事件只开工单一次） | Mission 层无幂等键 | `missionId + triggerId` 去重；重复只记事件 |
| 非法/缺字段事件 | BH 校验后拒绝 | Mission 无 schema 校验 | Mission 入口 schema + `invalid_event` |
| 未授权发起 | Eval/Gate 拒绝 | 演示未体现 | 准入拒绝写审计；不建 Mission |
| 策略版本变化 | BH 记录 policyVersion | Mission 未重校验 | 恢复/派工前重校验，变更只通知不撤销 |
| 时钟漂移/时区 | cron 本地时间 | 无检测 | tick 用 scheduler 时间；漂移 >30s 告警 |
| 错过计划窗口 | 到点即派工 | 无「迟到」策略 | `missedSlot: run-late / skip / ask` |

### B. 规划

| 场景 | 当前处理 | 缺口 | 补充设计 |
|---|---|---|---|
| DAG 有环 | 演示 `validatePlan` 报错 | 真实 API 未强制 | 提交前环检测，拒绝落库 |
| 未知 Pack / 能力 | 演示无 | 无 `capability_gap` | 规划校验：未知 Pack → 拒绝并提示 |
| 节点过多/过深 | 无 | 成本/上下文爆炸 | 上限：节点数、深度、扇出；超限要求人确认 |
| 计划超预算 | 无 | 无预估 | 规划时估算；超预算 → 计划评审 |
| 需求歧义 | 无 | 模型可能猜 | `ambiguity` → Attention，不派工 |
| 计划被注入篡改 | 无 | 外部内容可影响计划 | 计划提案只接受结构化字段；外部文本不能改 DAG |

### C. 调度

| 场景 | 当前处理 | 缺口 | 补充设计 |
|---|---|---|---|
| 全局并发满 | `skipped_global_busy` | Mission 只看状态 | 显示 queued + 原因；不重复派工 |
| Pack 锁冲突 | `skipped_pack_busy` | 同上 | 排队，记录等待时长 |
| 题锁冲突 | `skipped_topic_busy` | 同上 | 同上 |
| 重复派工 | 无 | tick 重入可能重复 | 派工前写 `dispatchKey`；幂等 |
| 到点但依赖未完成 | 显示「等依赖」 | 无迟到策略 | 依赖完成后按 `missedSlot` 处理 |
| 调度器重启 | BH 恢复 run | Mission 状态未对账 | 启动时 reconcile：running/queued/orphan |

### D. 执行

| 场景 | 当前处理 | 缺口 | 补充设计 |
|---|---|---|---|
| 节点超时 | BH `timeout` | Mission 无节点级超时 | `nodeTimeoutMin`；超时 → failed + 可重试 |
| 模型 429/限流 | BH 重试 | 无跨任务退避 | 指数退避 + jitter；Mission 预算感知 |
| 权限拒绝 | BH `permission_denied` | 无统一升级 | 直接 failed，不重试；Attention |
| 脚本崩溃 | BH error | 无部分输出处理 | 保留 stdout/stderr 证据；失败不吞 |
| 写冲突 | 演示串行 | 真实并发仍可能 | 写前锁；冲突 → 排队或失败二选一 |
| 上下文溢出 | BH compaction | Mission 节点可能爆 | 节点级 context budget；超限压缩/拆分 |
| 部分完成 | BH `incomplete` | Mission 无部分产物处理 | `partial` 报告；下游默认不启动 |
| 外部依赖不可用 | BH `opencode_unreachable` | 无熔断 | 熔断 + 退避 + 通知；不无限重试 |

### E. 报告与验收

| 场景 | 当前处理 | 缺口 | 补充设计 |
|---|---|---|---|
| 没有报告 | run 结束但无 report | Mission 会一直等 | 超时无报告 → `report_missing` |
| 迟到报告 | 无 | 可能覆盖新状态 | 报告带 `attempt/runId`；过期报告丢弃 |
| 误报成功 | 模型自报 success | 无证据校验 | evidence 必填；无证据 → `false_success` 挂起 |
| 契约不满足 | BH 契约校验 | Mission 无输出契约 | 节点输出 schema；不满足 → failed |
| 监看驳回 | BH supervisor_rejected | Mission 无二次处理 | 重试/转人工/重规划三选一 |

### F. 人工与注意力

| 场景 | 当前处理 | 缺口 | 补充设计 |
|---|---|---|---|
| 无人响应 | 一直等待 | 无 SLA | 超时提醒/升级/默认动作（不可逆必须等） |
| 审批人错误 | 无 | 无指派 | 审批人/角色；可转交 |
| 审批超时 | 无 | 卡死 | `approvalTimeoutMin` → 升级/催办 |
| 审批后 Mission 已关闭 | 无 | 迟到审批 | 拒绝并记录；需重新打开 |
| 注意力风暴 | 无 | 人被打爆 | 合并/限流/分级；同一 mission 每小时上限 |
| 审批撤销 | 无 | 状态不一致 | 只有未执行前可撤销；执行后走补偿 |

### G. 状态与恢复

| 场景 | 当前处理 | 缺口 | 补充设计 |
|---|---|---|---|
| 进程崩溃 | BH 恢复 run | Mission 内存态丢失 | 每步写 context/checkpoint；启动 reconcile |
| 写一半崩溃 | 无 | 半写文件 | 原子写（tmp + rename）；事件先写 |
| checkpoint 损坏 | 无 | 无法恢复 | 保留上一份；校验和；隔离损坏 |
| 事件重复/乱序 | 无 | 状态错乱 | 事件带 seq；幂等应用 |
| 记录膨胀 | 无 | 存储/上下文 | 归档 + 摘要 + 引用 |

### H. 安全与合规

| 场景 | 当前处理 | 缺口 | 补充设计 |
|---|---|---|---|
| 外部内容注入 | BH 有威胁扫描 | Mission 计划层无 | 外部文本只作数据；计划变更需校验 |
| 越权工具 | BH 权限 | Mission 节点继承 | 节点工具白名单；最小权限 |
| 密钥泄漏 | 本机配置 | 日志/报告可能带 | 脱敏；证据扫描 |
| 审计缺失 | run log | Mission 事件不全 | 所有提案/拒绝/审批落 events |

### I. 关闭与清理

| 场景 | 当前处理 | 缺口 | 补充设计 |
|---|---|---|---|
| 主动关闭 | 无 | 运行中/已排期未定义 | 停止派工；未跑取消；运行中先跑完 |
| 成功收口 | 演示有 | owned jobs 未关 | 关闭 Mission 创建的 job；独立 job 不动 |
| 孤儿任务 | BH orphan_failed | Mission 层无 | reconcile 发现无主 run → 标记/清理 |

---

## 3. 统一失败模型

每个节点失败时写一个 `failure` 对象：

```json
{
  "code": "node_timeout",
  "class": "transient",
  "retryable": true,
  "attempt": 2,
  "maxAttempts": 3,
  "sideEffects": ["pr_opened"],
  "compensation": "close_pr",
  "evidence": ["logs/run-123.log"],
  "at": "2026-11-24T09:30:00+08:00"
}
```

处理顺序：

1. **分类**：transient / permanent / authority / ambiguity / partial / data / security；
2. **可重试？** 只有 transient；
3. **有副作用？** 先补偿或对账，再重试；
4. **超过 maxAttempts？** 隔离（quarantine），不再自动重试；
5. **需要人？** 生成 Attention，带选项与影响；
6. **写记录**：失败也是证据，不能吞。

---

## 4. 关键策略补充

### 4.1 重试

- 只重试 transient；
- 指数退避：2s / 4s / 8s，带 jitter；
- `maxAttempts` 默认 3；
- 同一错误码连续 3 次 → 毒任务，隔离；
- 重试不清空证据，追加 attempt。

### 4.2 部分副作用

- 开 PR、写文件、发通知、调外部 API 都算副作用；
- 先写 `sideEffects`，再执行；
- 失败时按 `compensation` 补偿；不能补偿的标记 `manual_repair`；
- **禁止**在未对账的情况下自动重试有副作用的节点。

### 4.3 审批 SLA

- `approvalTimeoutMin` 默认 60 分钟；
- 超时 → 催办一次 → 再超时 → 升级给备选审批人；
- 不可逆操作（发布、删除、付款）**不自动通过**；
- 审批后 Mission 已关闭 → 拒绝，需重新打开。

### 4.4 到点但依赖未完成

- `missedSlot = run-late`（默认）：依赖完成后立即补跑，记录延迟；
- `skip`：错过就跳过，记 `skipped_slot`；
- `ask`：生成 Attention，让人决定补跑/跳过。

### 4.5 预算

- Mission 预算硬上限；接近 80% 提醒，100% 暂停；
- 暂停不是失败：保留状态，等人追加预算或关闭；
- 节点级预算：单节点超限 → 失败，不拖垮整个 Mission。

### 4.6 关闭/取消

- **关闭**：停止未来派工；`scheduled/pending` → cancelled；运行中先跑完；owned jobs 禁用；记录保留；
- **取消**：立即请求 run cancel；已产生的副作用走补偿；
- **成功收口**：关闭 owned jobs，保留独立 job；归档。

### 4.7 恢复

- 每次状态变化先写事件，再改内存；
- 原子写：tmp + rename；
- checkpoint 保留最近两份；
- 启动时 reconcile：running → 检查 run；queued → 重新派工；orphan → 标记。

### 4.8 注意力限流

- 同一 Mission 每小时最多 N 条 Attention（默认 6）；
- 同类合并；
- 低优先级进摘要，不即时打扰；
- 不可逆操作不受限流，必须即时。

---

## 5. 状态机补充

```text
draft → admitted → planning → running
running → waiting_human → running
running → paused（预算/暂停）
running → degraded（部分失败但可继续）
running → blocked（下游被卡）
running → quarantined（毒任务/数据损坏）
any → cancelled（人关闭）
running → succeeded / failed
```

节点：

```text
scheduled → pending → running
running → awaiting（审批）
running → failed（可重试）
failed → pending（retry）→ running
failed → quarantined（超过重试/毒任务）
any → cancelled（Mission 关闭）
```

---

## 6. 测试补充清单

### P0（先补）

1. tick 幂等：同一 tick 调两次不重复派工；
2. 节点超时：运行超时 → failed + 可重试；
3. 预算硬停：超预算 → paused，追加预算后恢复；
4. 毒任务：连续 3 次同错 → quarantined，不再重试；
5. 审批超时：60 分钟 → 催办 → 升级；
6. 错过窗口：run-late / skip / ask 三种；
7. 关闭：运行中先跑完、未跑取消、owned jobs 禁用；
8. 部分完成：partial 报告，下游不启动；
9. 误报成功：无 evidence → false_success 挂起；
10. 重启恢复：kill 后从 checkpoint 继续。

### P1

11. 写冲突并发；
12. 通知失败重试/去重；
13. 时钟漂移；
14. checkpoint 损坏回退；
15. 外部内容注入不改计划；
16. 注意力限流。

---

## 7. 当前 DEMO 已覆盖 / 未覆盖

| 已覆盖 | 未覆盖 |
|---|---|
| 失败重试（failOnce） | 节点超时 |
| 卡壳五种处理 | 毒任务隔离 |
| 人工验收 | 审批 SLA |
| 到点调度 | 迟到策略 |
| 写范围冲突串行 | 部分副作用补偿 |
| 预算展示 | 预算硬停 |
| 跳转/兼容 | 关闭/取消 |
| 上下文记录 | tick 幂等/重启对账 |

---

## 8. 建议的落地顺序

1. **P0 状态与幂等**：context/checkpoint、tick 幂等、重启 reconcile；
2. **P0 失败分类**：failure envelope、retry policy、毒任务隔离；
3. **P0 人工 SLA**：审批超时、升级、关闭后拒绝；
4. **P1 部分副作用**：sideEffects/compensation；
5. **P1 预算/超时**：硬停、节点级超时；
6. **P1 安全**：注入、白名单、脱敏；
7. **P2 注意力限流/时钟/归档**。

---

## 9. 一句话

> **异常处理不是「失败就重试」，而是「先分类，再决定重试、补偿、隔离还是上报」。**
> BH 已经把单任务的异常做得不错；Mission 要补的是跨任务的超时、预算、毒任务、审批 SLA 和状态一致性。
