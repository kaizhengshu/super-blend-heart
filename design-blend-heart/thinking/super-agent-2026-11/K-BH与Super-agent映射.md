# K · BH × Super-agent：把「能力装配」和「工作授权」接起来

> 2026-11-22 · 讨论稿（未落地）
> 前置：[J · BH 设计原则](./J-BH设计原则.md)（六个不变量）· [I · Super-agent 概念深挖](./I-Super-agent概念深挖.md)（领域模型）
> 一句话：**两者不在一个轴上——BH 管「能力怎么装、状态谁写」，Super-agent 管「活凭什么能开始、干到哪了、什么时候该找人」。所以不是替换，是叠一层。**

---

## 0. 一页结论

1. **BH 是「窄腰」**：所有能力过一次 `resolveLoadResult()`；每份真源一个写者；题是唯一 join key；完成是软的、拒绝是硬的（J 的 I1–I6）。
2. **Super-agent 是「授权 + 状态」模型**：Source→Trigger→Thread→Eval→Ticket+Mandate→Assignment→Report→Attention。它不解决「能力从哪来」。
3. **两者正交**，可以叠成四层：
   ```text
   L0 Trigger   （BH 现有：cron / 控制台 / 通知）
   L1 Admission （新增：Gate 确定性 + Assessment 模型，默认 observe）
   L2 Work      （新增：Mission=工单 + Mandate 授权 + Report 六态 + Attention）
   L3 Execution （BH 现有：Job/Run/Session + Pack/Skill/Agent + prompt/workflow/script）
   L4 Observe   （BH 现有：run.log / events / token-meter / 融融监看）
   ```
4. **只新增 4 个概念**：Mission、Mandate、Report、Attention。其余（Source/Thread/Subscription/Eval）能借现有资产就先借，别一次造完。
5. **顺序反直觉**：先做 Report/Attention，再做 Mandate，最后才做 Eval/Router。没有授权与状态，入口越聪明越危险。

---

## 1. BH 的设计解剖：六个不变量决定了「什么不能动」

（完整证据见 [J](./J-BH设计原则.md)；这里只留对结合有约束力的部分。）

| # | 不变量 | 对 Super-agent 结合的硬约束 |
|---|---|---|
| I1 | **单一装载出口** `resolveLoadResult()` | Mission 给节点派 Pack 时，必须仍走这个出口；不能新开一条「Mission 专用装载」 |
| I2 | **依赖只向下，任务现场在底座外** | Mission 属于 L1 控制面，只能依赖 L2/L3；不得让 L3 反向读 Mission 内部 |
| I3 | **一会话一 Pack，按会话/题解析，无全局默认** | 一个 Mission 要么统一 Pack，要么跨 Pack 串行；不能「按节点偷偷换 Pack 还并发」 |
| I4 | **题是唯一跨面 join key** | Mission 不能成为第二个身份系统；节点必须落到题上，Mission 只引用 `topicId` |
| I5 | **每份真源一个写者，写者收敛到一个进程** | Mission 状态只能由 console-api 写；scheduler 仍只管 runs；**不许新起编排进程** |
| I6 | **软完成、硬拒绝（两层判定）** | Report 是「结构化自报 + 监看」，不能假装成文件系统证明；权限拒绝仍立即失败 |

> 最容易被破坏的是 I5：加一个「Mission 编排器」进程最顺手，但它会同时踩中 BH 的单调度进程约束和托管 OpenCode 的进程内状态，直接复现 `prompt_not_in_session`。

J 还给了两条对「并发 DAG」特别重要的提醒：

1. **装配不能共用单槽。** BH 现在用 `.opencode/bh-session-load.json` 做「写 → reload → 建会话」的单槽交接，本身已是非原子竞态（AP:24-26）。并发节点若共用这个槽，会串 Pack。**Mission 必须做到「每节点一份装配记录」**（`missionId/nodeId → pack/skills/agent/output`）。
2. **join key 要两级。** BH 的 `task_id` 只代表「一个任务」；Mission 是「任务组」。只靠 `task_id` 会把 DAG 压平成队列（「一题一 job、同题串行」）。**必须是 `missionId` + `nodeId/topicId` 两级。**

---

## 2. 映射表：每个 Super-agent 概念落到 BH 哪里

| Super-agent | BH 对应物 | 匹配度 | 结合方式 | 新建？ |
|---|---|---|---|---|
| **Source** | cron / 控制台 / 通知池 | 部分 | 先给 Trigger 加 `sourceId`，不做事件总线 | 否 |
| **Trigger** | `trigger-queue/<id>.json` | 部分 | 加 `idempotencyKey`、`actor`、`strength` | 改字段 |
| **Thread** | **题（`topicId`）** | 强 | 题就是「同一件事的连续上下文」；事件追加到题目录 | 否 |
| **Eval · Gate** | 调度闸门（enabled/重叠/全局/单题/单 Pack） + 权限 | 部分 | 闸门保留为「资源闸门」；新增「谁能发起」的准入判断 | 是 |
| **Eval · Assessment** | 无 | 无 | 可选模型研判；默认 `observe`，只记录「本来会接」 | 是 |
| **Ticket** | **Mission（新）** | 无 | 工单 = 被授权的工作单元；节点落到题 | **是** |
| **Mandate** | 无 | 无 | 授权单：scope / strength / policyVersion / 命中规则 | **是** |
| **Assignment** | **Run** | 强 | 复用；加 `missionId/nodeId/assignmentId` | 改字段 |
| **Executor** | OpenCode session + 题目录 | 强 | 复用；`sessionMode:new` 已经是隔离执行 | 否 |
| **Report** | `batch_completion` + run status | 中 | 扩成六态；run 状态只做投影 | 改协议 |
| **Attention** | 闸门 / `needs_user` | 中 | 结构化提问 + 可恢复；`needs_user` 不再是终态 | 改状态机 |
| **Channel** | `delivery` + 通知 | 强 | 复用 file/webhook/both/none | 否 |
| **Subscription** | 无 | 无 | v1 不做；Mission 只「引用题」，不做扇出 | 否 |
| **Policy** | 执行规范 + pack-load + 权限 | 部分 | 版本化：`policyVersion` = 规范 + 审批策略的哈希 | 是 |
| **Worker slots** | `globalMaxRunning` + `maxConcurrent` | 部分 | 保留为简化槽位；Mission 并发再乘一层 | 改配置 |

读数：**BH 在 L3（执行）上比 Super-agent 原型强；在 L1/L2（准入与授权）上几乎是空白。**

---

## 3. 正交性：哪些能叠，哪些会打架

### 能叠（1+1>2）

| BH 的强项 | Super-agent 的强项 | 叠出来的东西 |
|---|---|---|
| 异构 Worker（prompt/workflow/script） | 按情况分工 | Mission 可以给节点派「脚本做归档、prompt 做调研、workflow 做开发」 |
| Pack = 方法注入 | Worker preset | 每个节点带「岗位说明书」：方法、产物根、技能 |
| 题 = 上下文 + 产物根 | Thread | 题天然是 Thread，且比 Thread 多了产物归属 |
| 跑批异步 + 心跳 | Assignment | 已有派工骨架，只差槽位与恢复语义 |
| 融融监看 | Watchdog | 监看语义已有，只差「Mission 级」 |
| token-meter | 成本约束 | 已经有归因基础 |

### 会打架（必须先裁决）

| 冲突 | 原因 | 裁决 |
|---|---|---|
| **Mission 想并发多个不同 Pack 的节点** | I3：同 Pack 才能并发，且全局只允许一个 Pack 在跑 | v1：一个 Mission 统一 Pack；跨 Pack 节点串行 |
| **Mission 想自己写状态** | I5：每份真源一个写者 | Mission 状态只由 console-api 写；新增 `missionTick` 必须在其进程内 |
| **Mission 想替代题** | I4：题是唯一 join key | Mission 只引用题，不替代；节点 = 子题，两级 id |
| **并发节点共用装配单槽** | `.opencode/bh-session-load.json` 单槽且非原子 | 每节点一份装配记录，不共用单槽 |
| **Report 想做成硬判定** | I6：完成是软的 | 保留「自报 + 监看」两层；Report 只是把软判定结构化 |
| **Eval 想接管调度闸门** | 闸门是资源约束，不是授权 | 两层分开：资源闸门先跑，准入判断后跑 |

---

## 4. 结合后的架构：Mission over Topics

推荐形态：**一个 Mission = 一个父题 + N 个子题 + 一张 DAG + 一张授权单**。

```text
Mission（父题 topicId）
├─ mandate: scope / strength / policyVersion
├─ plan.yaml: nodes[]（每个 node 绑定一个子题）
├─ events.jsonl: 追加式事件（派发/报告/审批/重规划）
└─ nodes/
   ├─ n1 → 子题 A（Pack: superpowers；kind: prompt）
   ├─ n2 → 子题 B（Pack: superpowers；kind: script）
   └─ n3 → 子题 C（Pack: superpowers；kind: workflow）
```

为什么是「子题」而不是「Run」：

- **I4 要求题是 join key**：只有节点有自己的题，产物、进度、会话、通知才能按同一个 id 归因；
- **同题不并行**：节点各自成题，才能在不破坏「同题串行」的前提下并行；
- **Pack 约束**：子题继承 Mission 的 Pack，天然满足 I3。

### 状态机（与 BH 现有状态对齐）

**Mission**

```text
draft → admitted（有 mandate）→ planning → plan_review → running
                  ↑                                      ├→ waiting_human（Attention）
                  └──────────────────────────────────────┤→ succeeded / failed / cancelled
```

**Report 六态 → run 状态投影**（Report 是事实，run 状态是投影）

| Report | run.status | 说明 |
|---|---|---|
| `progress` | `running` | 有实质进展 |
| `waiting` | `running`（带 waiting 标记） | 等触发/等下一轮，不占人 |
| `ready` | `success` | 可交付，等 review 或解锁下游 |
| `blocked` | `needs_user`（可恢复） | 等人，但**不再是终态** |
| `failed` | `error` / `timeout` | 失败，可重试 |
| `dropped` | `skipped_*` / `no_match` | 无需处理，不打扰人 |

### 数据模型（最小）

```yaml
# missions/<missionId>/mission.yaml
mission_version: 1
id: mis-20261122-01
topicId: pay-v2-migration          # 父题（I4）
pack: superpowers                   # v1：统一 Pack（I3）
status: running
mandate:
  scope: { systems: [pay-gateway], writeGlobs: ["src/pay/**"], budgetTokens: 1200000 }
  strength: explicit                # explicit | inferred
  policyVersion: "2026-11-22.3"     # 执行规范 + 审批策略的哈希
  matchedRules: [migration-standard]
nodes:
  - id: research
    topicId: pay-v2-research        # 子题
    kind: prompt
    deps: []
  - id: design
    topicId: pay-v2-design
    kind: workflow
    deps: [research]
  - id: archive
    topicId: pay-v2-archive
    kind: script
    deps: [design]
```

**Report**（扩展现有 `batch_completion`）

```json
{
  "report": {
    "state": "blocked",
    "summary": "需要确认灰度比例",
    "artifacts": ["design.md"],
    "attention": { "question": "灰度 5% 还是 10%？", "options": ["5%","10%"], "impact": "影响回滚窗口" },
    "blocked_reason": null,
    "open_question": null
  }
}
```

> 兼容做法：老字段 `batch_completion.completed` 保留，新增 `report.state`；老 run 不受影响。

---

## 5. 分期：先补状态，再补授权，最后补入口

### P0 · Report + Attention（2 周，不动 Mission）

- 给 `batch_completion` 加 `state` 六态 + `attention` 结构化字段；
- `needs_user` 从终态改成可恢复态（保留 run，人答完继续）；
- 控制台详情页显示「在等什么、选项是什么」；
- **验收**：一个任务停 3 天，恢复后接着跑，且能回答「当时在等什么」。

### P1 · Mission + Mandate（2–3 周）

- 新增 Mission 实体（父题 + 子题 + plan + events）；
- Mandate：scope/strength/policyVersion；恢复前重新校验；
- `missionTick` 长在 console-api 里（I5），scheduler 仍只管 run；
- **验收**：规则改严后，在途 Mission 不受影响，但恢复时被拦下并说明原因。

### P2 · Eval / observe（3–4 周）

- Gate：确定性判断「谁可以发起、强度是什么」；
- Assessment：模型研判「值不值得做」，默认 `observe` 只记录；
- 切 `auto` 必须显式，且每条主动接单要命中一条人写的规则；
- **验收**：观察一周，能回答「它本来会接哪些活、为什么」。

### P3 · Source / Subscription（按需）

- 只有真的接 IM/PR 入口时才做；
- 此时题才需要「事件流 + 订阅扇出」，且订阅**不授予权限**。

---

## 6. 风险清单

| 风险 | 表现 | 对策 |
|---|---|---|
| 两个身份系统 | Mission 与 topic 各记一套，产物对不上 | Mission 只存 `topicId`，不存产物路径 |
| 写者冲突 | Mission 状态被 scheduler 顺手改 | 写职责表加一行：Mission 只由 console-api 写 |
| Pack 并发幻觉 | Mission 里混 Pack，调度时被静默跳过 | 校验器直接拒绝跨 Pack 并发计划 |
| 概念膨胀 | 一次引入 12 个概念 | 只新增 4 个；Source/Thread/Subscription 延后 |
| 授权形同虚设 | Mandate 只是记录，不参与校验 | 恢复前必须重校验，失败则拒绝恢复 |
| 观察期被跳过 | 直接 auto | 默认 observe；切换留审计 |

---

## 7. 一句话总结

> **BH 已经把「能力怎么装、谁来写、写哪里」解决得很好；Super-agent 补的是「活凭什么开始、干到哪了、什么时候该找人」。**
> 结合的关键不是加 Router，而是**在题之上加一层 Mission，在完成之上加一层 Report，在审批之上加一层 Attention，在开始之前加一层 Mandate**——四样都遵守 BH 的六个不变量。
