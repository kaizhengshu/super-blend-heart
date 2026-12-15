# 超级智能体 × blend-heart：方案讨论稿（v0.1 · 未落地）

> 日期：2026-11-22 · 状态：**只讨论，不动代码**
> 底稿：[A · BH 能力盘点](./A-BH能力盘点.md) · [B · omo / hermes 已有研究](./B-已有研究-omo与hermes.md) · [C · 市面最佳实践](./C-市面最佳实践.md) · [D · GitHub 参考方案](./D-GitHub参考方案.md) · [E · 自媒体与博主观点](./E-自媒体与博主观点.md) · [F · 模板与自主流程](./F-模板与自主流程.md) · [G · DeepSeek Super-agent 对照](./G-DeepSeek-Super-agent对照.md) · [I · Super-agent 概念深挖](./I-Super-agent概念深挖.md) · [J · BH 设计原则](./J-BH设计原则.md) · [K · BH × Super-agent 映射](./K-BH与Super-agent映射.md)
> 可视化：[demo/index.html](./demo/index.html)（单文件，直接双击打开）

---

## 0. 一句话结论

**能做，而且 BH 的底子比想象中好；但不要做成「一个超级 Agent 会话」。**

正确形态是：**Mission（任务组）+ 确定性编排器 + 现有 run 当子任务**。
LLM 只在两个位置出现——**规划**（拆任务、派 Pack/Skill/Agent）和**异常裁决**（重规划、歧义）。
中间的调度、重试、审批、解锁全部是确定性代码，因为这部分一旦交给 LLM，就会同时失去可审计性、可恢复性和成本控制。

这也正好回答你的直觉：「BH 现在的架构天然支持」——**对一半**。它的原语（Job / Run / 题目录 / 通知 / Token）确实是编排器需要的零件，但缺三样结构性东西（见 §1.2），不是加几个字段就能补上的。

---

## 1. 先对齐事实：BH 现在到底有什么

> 完整证据（file:line）见 [A · BH 能力盘点](./A-BH能力盘点.md)，这里只放结论。

### 1.1 已经可以直接复用的（别重造）

| 资产 | 位置 | 为什么对编排有用 |
|---|---|---|
| Job / Run 两层 + 持久化 | `control/batch/jobs.yaml` · `runs/<runId>.json` | 子任务天然就是一次 run，执行历史/重试/取消都是现成的 |
| 触发队列 | `control/batch/trigger-queue/` | 手动派发入口，可被编排器复用 |
| 题目录契约 | `task-topic.md` · `topic-progress.md` | 跨 session 的产物交接点 |
| **结构化完成协议** | `batch_completion{completed,summary,artifacts,blocked_reason,open_question}` | **这就是子任务回传协议**，不需要发明第二套 |
| Pack / Skill 四槽 | `registry/packs.yaml` · `pack.yaml` | 节点级「装配」的现成单位 |
| **7 个工人 subagent** | `.opencode/agents/default-dev-agents/bh-worker-*` | 「数字员工」已经写好了，只是没接到任务上 |
| 通知 / 投递 / Token 计量 | `bh-batch-notification-lib` · `token-meter` | 审批提醒、汇报、成本归因都能接 |
| 控制台 | `bh-web/` | 新页面挂进去即可，不用另起前端 |

### 1.2 真正缺的三样（必须新增模型层）

1. **任务之间的「边」**：Job 和 Run 都没有 `parentId / dependsOn / triggerOn`，也没有「组」的概念。现在是「单 Job → 多次 Run」，不是工作流。
2. **可恢复的人工闸门**：`needs_user` 是个**终态**，停住后没有恢复接口；`question` 直接 `question_blocked`。也就是说「跑到一半停下来等人、然后再继续」目前做不到。
3. **决策与事件的落盘**：现在只有 run 结果，没有「谁在什么时候批了什么、为什么驳回」。审批一旦发生，必须可追溯、可回放。

### 1.3 五条会直接影响方案的硬约束

| # | 约束 | 证据 | 对方案的影响 |
|---|---|---|---|
| C1 | 只允许一个调度进程 | `control/batch/README.md` 进程纪律 | 编排器必须长在 `bh-console-api` 的 tick 里，不能另起一个进程 |
| C2 | 同一 session 不能并发 prompt | runner 轮询/互斥逻辑 | 每个子任务必须 `sessionMode: new`，不能共享会话 |
| C3 | 同一 OpenCode 同时只能跑一个 Pack | `hasRunningDifferentPack` | **v1 建议一个 Mission 统一 Pack**；跨 Pack 节点只能串行 |
| C4 | 并发是四道闸门 | `globalMaxRunning=2`、单 Job `maxConcurrent`、单题 1 个 running、一题一个 continue workflow | 真并行的上限很低；「并行」要先算清楚值不值 |
| C5 | 完成是模型自报（软判定） | `SYSTEM_COMPLETION_ASK_PROMPT` | 节点结果必须结构化 + 可校验，必要时加独立验收节点 |

> C3 是这次讨论里最容易被忽略、但会直接决定「每个任务能不能用不同 Pack」的一条。**除非我们改运行时的会话级 skill 解析，否则 v1 只能一 Mission 一 Pack。**

---

## 2. 市面怎么做：只挑对 BH 有用的

> 完整分析（23 个对象、横向对比表、16 条失败模式、27 个一手来源）见 [C · 市面最佳实践](./C-市面最佳实践.md)。

### 2.1 五条行业共识

1. **编排原语只有三类**：代码写死的 workflow、LLM 自主决定（handoff）、**代码给骨架 + LLM 填子任务**。生产系统绝大多数选第三类。
2. **多 agent 的收益主要来自「并行 + 更多 token 预算」，不是「分工更聪明」**。Anthropic 的 orchestrator-worker 在内部评测高 90.2%，但 **80% 的性能方差由 token 用量解释**；代价是 multi-agent ≈ **15×** token、单 agent ≈ 4×。而且 Anthropic 自己说：**编码任务里真正可并行的部分比研究任务少**——这条对 BH 最扎心，因为 BH 的主负载就是开发任务。
3. **上下文隔离是双刃剑**：子 agent 看不到父会话历史，所以必须显式设计「共享什么」。Cognition 的要求是共享**完整决策轨迹**，而不是一句任务描述；Anthropic 的做法是子任务产物落文件、只回传轻量引用。
4. **审批必须是可中断、可持久化、可恢复的一等状态**。LangGraph 的 `interrupt()+checkpointer`、OpenAI 的 `needs_approval+RunState`、Deep Research 的「先给计划、可改再跑」，三家已经收敛到同一形状。
5. **可视化都收敛到「列表 + 状态 + 谁在等谁 + 工件」**，没有一家把漂亮 DAG 当主界面（只有 Airflow/Dagster 这类静态调度器是）。

### 2.2 三条仍在争议

- **到底该不该建多 agent**：Cognition 主张默认排除（上下文共享不了），Anthropic / Google / Factory / Cursor 都在生产里做。分歧点不是并行，是**上下文能否压缩共享**。
- **依赖该动态生成还是预声明**：动态灵活但不可审计、容易过度分解（Anthropic 早期出现过「简单问题 spawn 50 个 subagent」）；预声明可审计但不适应开放任务。主流妥协是「模板骨架 + 动态填肉」。
- **审批放工具层还是里程碑层**：细粒度噪声大 vs 粗粒度漏错误，三家 SDK 都同时提供，没有定论。

### 2.3 关于 Grok，需要泼一盆冷水

Grok 4 Heavy 的「多 agent」是**同一个问题的多个独立解法，然后比较取优**（Musk 的「学习小组」比喻），**不是** orchestrator 把任务拆成不同子任务再汇总。
它没有 DAG、没有中间工件、没有可审批的中间态，编排细节官方从未披露（agent 数、聚合算法、是否共享上下文都是黑盒）。

所以：**Grok 是「提高单点答案质量」的路线，不是「提高任务吞吐与可审计性」的路线。** 它能给我们的一条产品启示是——**把编排档位做成用户可见的选项**（fast / deep / swarm），而不是让 LLM 自己偷偷决定开几个 agent。

### 2.4 一条反方证据，必须正视

Cognition 的 "Don't Build Multi-Agents" 举的例子很致命：子任务 1 把背景做成马里奥风格、子任务 2 做了只不像样的鸟，汇总 agent 被迫收拾两个误解。**即使把原始任务复制给 subagent 也不够，因为多轮对话里的隐含决策无法被完整转述。**

对 BH 的直接推论有两条：
- 子任务 brief 必须带**上游决策摘要**，不能只给「任务描述」；
- **同一文件 / 同一产物只允许一个执行者写**。

---

## 3. 我建议的形态：Mission

### 3.1 三层，各司其职

```text
┌─────────────────────────────────────────────────────────────┐
│ L1  Planner（LLM，一次）                                     │
│  目标 + 能力目录 → plan.yaml（节点/依赖/装配/闸门/验收/预算） │
│  产物落盘、可校验、可人工改                                   │
└───────────────────────────┬─────────────────────────────────┘
                            │ plan.yaml（v1, v2...）
┌───────────────────────────▼─────────────────────────────────┐
│ L2  Orchestrator（确定性，常驻 tick）                        │
│  算 ready 集 → 派发 run → 回写结果 → 解锁下游 → 重试/超时     │
│  预算/并发/写冲突/死锁对账；异常时才叫 LLM 重规划             │
└───────────────────────────┬─────────────────────────────────┘
                            │ 每次派发 = 一条 run
┌───────────────────────────▼─────────────────────────────────┐
│ L3  Worker（现有能力，不改）                                 │
│  一次 run = 一个 OpenCode session（sessionMode:new）          │
│  Pack 提供方法/产物根，Agent 提供角色，Skill 提供手艺         │
│  结果按 result.md（= batch_completion + decisions）回传       │
└─────────────────────────────────────────────────────────────┘
```

关键点：**L1 和 L2 的边界是文件**。planner 的输出不是聊天记录，是一份可 diff、可校验、可回滚的 `plan.yaml`；orchestrator 不读模型的「想法」，只读文件和 run 状态。

### 3.2 为什么不是「一个超级 Agent 会话」

| 维度 | 一个超级会话（LLM 自己调度） | Mission（确定性编排） |
|---|---|---|
| 进程重启 | 全丢 | 从 plan + runs 恢复 |
| 等人审批 | 会话挂着/超时 | 持久状态，等几天也行 |
| 单点失败 | 整段重跑 | 只重跑失败节点 |
| 并行 | 受单会话串行限制 | 多 run 并行（受 C4 约束） |
| 可审计 | 只能看聊天记录 | 事件流 + 决策记录 + run 历史 |
| 成本 | 每 tick 都烧 token | 只有规划和异常烧 token |
| 错误传播 | LLM 自己判断 | 闸门 + 结构化验收拦截 |

一句话：**会话是「工作记忆」，Mission 是「工作流」。长期任务必须把状态放在会话外面。**

### 3.3 数据模型（草案）

**目录**：`../design-docs/<pack>/_missions/<missionId>/`

```text
mission.yaml          # 目标、策略、状态、预算
plan.yaml             # 当前版本的计划（planner 产物，可人工改）
events.jsonl          # append-only：派发/完成/审批/重试/重规划
approvals.json        # 审批决定（与事件流互为索引）
nodes/<nodeId>/
  brief.md            # 下发给该节点的完整上下文（含上游决策摘要）
  result.md           # 结构化回传（frontmatter + 人读正文）
  artifacts/          # 该节点产物（或指向 Pack output 的引用）
```

**mission.yaml**

```yaml
mission_version: 1
id: mis-20261122-01
title: 支付网关 v1 → v2 迁移
goal: |
  接口兼容、数据可回滚、灰度可控；不引入新的外部依赖。
pack: superpowers                 # v1：一个 Mission 一个 Pack（受 C3 约束）
owner: zhang.san
status: running                   # planning|plan_review|running|paused|awaiting_approval|succeeded|failed|cancelled
policy:
  maxParallel: 2
  budgetTokens: 1200000
  autoApprovePlan: false
  onNodeFailure: retry_then_replan
  maxReplans: 2
planRef: plan.yaml
```

**plan.yaml（节点）**

```yaml
plan_version: 1
nodes:
  - id: n-design
    title: 迁移方案设计
    type: task                    # task | gate | script | join | plan
    dependsOn: [n-research-api, n-research-data]
    assignee:
      pack: superpowers
      agent: bh-worker-backend    # 需先支持作为 run 的 agentId（见 §6 Q7）
      skills: [brainstorming, writing-plans]
      model: strong
    input:
      from: [n-research-api, n-research-data]
      artifacts: ["research/api-diff.md", "research/data-migration.md"]
    acceptance:
      - 明确灰度比例与回滚步骤
      - 兼容层保留 v1 读路径
    writeScope: ["design-docs/pay-v2/**"]     # 写冲突守卫用
    gate: { after: true }                       # 设计评审
    retry: { max: 2, backoffMs: 60000 }
    timeoutMs: 1800000
```

**result.md（= 现有 `batch_completion` 的超集）**

```yaml
---
node: n-impl-api
run: run-20261122-101500-abc123
status: success           # success | incomplete | failed | blocked
summary: 兼容层与 v2 API 完成，单测 96 通过
artifacts: ["src/api/**", "test/api/**"]
blocked_reason: null
open_question: null
decisions:                # ← 新增：供下游，不靠聊天记录
  - 兼容层保留 v1 读路径，写路径只走 v2
  - 错误码沿用旧枚举，新增 code 走扩展字段
---
人读正文……
```

> `completed/summary/artifacts/blocked_reason/open_question` 五字段已经在 `opencode-completion-lib.mjs` 里被使用，**只加一个 `decisions`，不另起协议**。

### 3.4 状态机

**Mission**

```text
draft → planning → plan_review ─┬→ running ⇄ paused
                                │     │
                                │     ├→ awaiting_approval → running
                                │     ├→ succeeded
                                │     └→ failed / cancelled
                                └→ 驳回 → planning（plan v2）
```

**Node**

```text
pending → ready → running → succeeded ─┬→ (gate.after) awaiting_gate → done
                          │             └→ done
                          ├→ failed → retry(ready) | failed_final → Mission 重规划
                          ├→ needs_user → （人工处理后）running
                          └→ skipped（前置失败或被策略跳过）
```

**与现有 Run 状态的映射**（不新增 run 状态，保持兼容）：

| Run 终态 | Node 语义 |
|---|---|
| `success` | succeeded |
| `incomplete` | needs_review（默认不自动解锁下游） |
| `error` / `timeout` / `orphan_failed` | failed（可重试） |
| `question_blocked` | needs_user |
| `cancelled` | cancelled（Mission 级取消才批量取消） |

**闸门不是 run**。它存在 `missions/<id>/approvals.json` + 事件流里，UI 上画成伪节点。这样审批等一周也不会占着 session。

### 3.5 人工闸门的三种位置

| 类型 | 触发点 | 典型场景 | 驳回后的动作 |
|---|---|---|---|
| `plan_review` | planning 之后 | 拆得太粗/太细、装配不对、预算超 | 带意见重规划（plan v2） |
| `node_before` | 高风险节点派发前 | 要改生产配置、要删数据 | 节点保持 pending，人工改计划或放行 |
| `node_after` | 节点成功后、解锁下游前 | 设计评审、方案评审 | 节点重跑（带反馈），不污染下游 |

两条安全默认值（来自 Claude Code 的教训）：
- **子 agent 的输出不能作为审批依据**（它可以写「已获批准」，这只是文本）；
- **沉默不是同意**：超时默认保持等待，不自动放行。

### 3.6 上下文交接：靠文件，不靠记忆

节点 `brief.md` 由编排器生成，固定五段：

```text
1. 角色与目标（这个节点是谁、要对什么负责）
2. Mission 目标与约束（每次都带，防止局部最优）
3. 上游决策摘要（来自各上游 result.md 的 decisions 字段）
4. 输入产物（绝对路径 + 一句话说明）
5. 交付要求（acceptance + result.md 契约 + 写范围）
```

这直接对应 Anthropic 的「产物落文件、只回传引用」和 Cognition 的「共享完整决策轨迹」。BH 已经有 `composeExecutionSystem` 的注入位置，扩展成本很低。

### 3.7 装配：Pack / Skill / Agent 怎么选

planner 不读整个仓库，它读一份**确定性生成的能力目录**（packs + agents + work-types + 可选 `capabilities` 块），然后为每个节点输出 `assignee`。

建议给 `pack.yaml` 加一个**可选**的 `capabilities` 块（不加也能跑，只是 planner 选择质量差一些）：

```yaml
capabilities:
  good_for: ["多系统方案设计", "需要 TDD 的实现", "代码评审"]
  not_for: ["单文件小改", "纯问答"]
  cost: medium          # low | medium | high
  output_kind: docs+code
```

**校验是确定性的**（planner 输出不可信）：
- id 唯一、依赖存在、无环；
- `assignee.pack` 存在且 = Mission Pack（v1）；
- `assignee.agent` 存在且允许作为 run 的 agent；
- 每个 task 节点必须有 `acceptance`；有写的节点必须有 `writeScope`；
- 节点数 ≤ 20、闸门数 ≤ 5、预算合计 ≤ Mission 预算。

> **边界：planner 只能「选」，不能「造」。** 它不能运行时新建 Pack / Skill / Agent，只能从 `registry/` 已注册的能力里指派；缺能力时它应该输出一个 `capability_gap`，由人来补。理由很实际：Pack 是受治理、可评审、随升级包分发的资产；让 LLM 现场造一个「临时 Pack」，等于绕过了评审与分发链路，后面没人能维护。这条如果松掉，整套东西的可审计性就没了。

### 3.8 调度与并发

每个 tick（复用现有 60s tick，可单独配 15s）：

```text
1. reconcile：读所有 running 节点的 run 记录 → 终态则回写 result、发事件
2. 算 ready：deps 全部 succeeded 且闸门未阻塞且未运行且还有重试次数
3. 过滤：Mission 并发上限 / 全局上限 / 写范围冲突 / Pack 冲突
4. 派发：创建 run + executeRun（fire-and-forget，沿用 console-api 现有做法）
5. 闸门：到点则置 awaiting_approval + 通知
6. 对账：无 running、无 ready、也未全部完成 → 标 stuck 并告警（**防状态滞后死锁**）
7. 预算：超预算 → 暂停 + 通知，不杀正在跑的节点
```

**写冲突守卫**比 worktree 便宜得多，也更适合 BH 的跨仓场景：

```text
node A writeScope: ["src/api/**"]
node B writeScope: ["src/web/**"]      → 可并行
node C writeScope: ["src/**"]          → 与 A/B 都冲突，排队
```

**关于「并行」的现实预期**：`globalMaxRunning=2`，而 BH 主负载是开发任务（Anthropic 明确说编码任务可并行的部分少）。所以 v1 的并行收益主要来自「调研/评审/验证」这类只读节点，写节点老老实实串行。不要为了并行而并行。

### 3.9 可视化

**列表优先，DAG 是钻取**（这是行业收敛的形态，也是运营时真正好用的形态）：

```text
/missions
  ⏳ 等待你处理 (2)     ← 审批队列，唯一入口
  ▶ 进行中 (3)
  ✓ 最近完成 (12)

/missions/:id
  ├ 顶部：目标 / 状态 / 进度 / 已用预算 / 预计剩余
  ├ 主体：DAG 画布（分层布局，节点=角色+装配+状态）
  ├ 右侧抽屉：节点 brief / result / run / 产物 / 审批按钮
  └ 底部：事件流 + 执行时间线（gantt）
```

DAG 画布不需要引图库：分层布局 + SVG 贝塞尔曲线就够了（demo 就是这么做的），避免给 `bh-web` 增加重依赖。

### 3.10 与现有单任务的关系

- **单任务零改动**：Job / Run / 调度器现有路径不动，Mission 是新增的一层。
- **Mission 节点可以引用现有 Job**（`jobRef`），复用其模板/定时/投递；v1 先做内联派发。
- **迁移**：不做数据迁移。想试点的场景新建 Mission 即可。
- **开关**：`missions.enabled`，默认关；控制台隐藏入口。

### 3.11 两种来源：模板与自主规划

同一个 `plan.yaml`，两个来源，一个回路：

| | 模板（人维护） | 自主（agent 生成） |
|---|---|---|
| 本质 | 把人的判断**前置** | 把人的判断**后置到闸门** |
| 产物 | 骨架 + 参数 + 槽位，实例化即可跑 | 现场生成 DAG |
| 评审 | 形状已审，默认跳过计划评审 | 必须校验 + 按风险设闸门 |
| 风险 | 僵化、参数太多、模板爆炸 | 绕过审批、过度分解、成本失控 |

四条硬设计：

1. `plan.yaml` 带 `origin`（template / agent / hybrid）、`templateRef`、`deviations`——执行器只认一种格式。
2. **闸门由策略计算，plan 只能加不能减**。否则 agent 会为了跑得快而少写审批，这是「自主创建流程」最危险的地方。
3. agent 可以**提议**模板，但**发布必须人审**：创建 ≠ 发布。模板是可复用资产，入库要签字。
4. 跑完 `Retro`：好流程沉淀为模板、模板偏差回灌修订——人写的模板让 agent 少犯错，agent 跑出的好流程让人多一个模板。

> 完整数据模型、材料清单、自主分级（A0–A3）、UI 入口见 [F · 模板与自主流程](./F-模板与自主流程.md)。

### 3.12 再往上一层：入口 / 路由（参考 DeepSeek Super-agent）

DeepSeek 在 2026-10-31 发布的 Super-agent，管的是**任务之间**：常驻 Router 接 IM/PR/邮件，判断派给谁；Worker 隔离执行。它明确**不介入单任务内部的拆解**——那恰好是 Mission 的活。

所以两者可以叠成三层：

```text
Trigger（IM / PR / 定时 / 控制台）
   → Router（轻模型，只判断：简单任务直接跑 / 复杂目标开 Mission）
      → 单 run（现有 Job）  或  Mission（Planner → DAG → Worker）
         → Watchdog（融融监看，升级为 Mission 级）
```

三条可直接借的硬规则：**Router 不拆任务、Planner 不执行任务、Worker 不直接对外**。

v1 可以先不做 Router（入口仍用控制台 + 定时），但架构图上要给它留位置；否则以后加事件入口时，会把判断逻辑塞进 Mission 里，又变成一团。

> 详见 [G · DeepSeek Super-agent 对照](./G-DeepSeek-Super-agent对照.md)。



---

## 4. 分三期落地（每期都能独立验收）

### P0 · 对齐（3–5 天，不碰运行时）

- `mission.yaml` / `plan.yaml` schema + 纯函数校验器（含单测）
- 一份真实场景的 fixture mission
- 只读的 Mission 详情页 + DAG（数据来自文件，不执行）
- **验收**：能对着真实任务把计划讲清楚，UI 不改数据

> 这一期的价值是「让讨论有共同对象」。你现在的 demo 就是这个阶段的样子。

### P1 · 可用（1–2 周）

- `bh-planner` agent：读目标 + 能力目录 → plan.yaml
- 计划校验 + 人工确认闸门（plan_review）
- orchestrator tick：派发 / 回写 / 解锁（先只支持串行 + 扇出/汇聚）
- 节点 result 契约（batch_completion + decisions）
- **验收**：一个真实任务从「目标」跑到「交付」，中间至少一次人工确认，进程重启后能续

### P2 · 好用（2–4 周）

- 并行调度 + 写范围冲突守卫 + Mission 预算
- 事件流 / 时间线 / 「等待你处理」队列
- 失败重试、死锁对账、重规划（plan v2 + diff）
- Mission 模板（把「数字员工团队」固化下来）
- **验收**：失败一个节点只重跑它；驳回设计不改实现；预算超限能停

### P3 · 可选（有真实需求再做）

- 动态 fan-out（按调研结果决定并行数）
- 跨 Mission 依赖
- 节点内部用 OpenCode 原生 subagent 做并行调研（会话内、易失，只用于只读节点）
- Token 归因到节点 + cache 命中率

---

## 5. 成本与风险

| 风险 | 具体表现 | 缓解 |
|---|---|---|
| **成本爆炸** | multi-agent ≈ 15× token；planner 过度分解（Anthropic 出现过 spawn 50 个） | 节点数硬上限、预算上限、planner 提示里写「用力刻度」、模型分层 |
| **状态滞后死锁** | 节点跑完了没回写，下游永远 blocked（Claude Code 已知问题） | 每 tick 对账 + 心跳超时 + 人工「强制解锁」 |
| **上下文丢失** | 子任务不知道上游的隐含决策，产出不兼容 | brief 必带 decisions 摘要；关键产物落文件；验收节点 |
| **审批疲劳** | 每个节点都审批，最后变成无脑点通过 | 只在高风险节点设闸门；计划审批一次；支持「本 Mission 内同类自动通过」 |
| **写冲突** | 两个并行节点改同一文件，互相覆盖 | 声明式 writeScope + 编排器拒绝重叠 |
| **Planner 失控** | 拆出 20 个「调研」节点，或把简单任务拆复杂 | 校验器 + 人工确认 + 模板骨架（v1 只允许三种形状） |
| **公司版合并** | 新增面大，合并成本高 | 新增文件为主；集成点只有 3 处（tick / console 路由 / web 路由）；按 §0.3 出包 |

**一个反直觉的建议**：v1 **不要做「任意 DAG」和拖拽编辑器**。计划仍然是 DAG，但只允许三种骨架——**串行、并行扇出+汇聚、审批插入**。任意图形会把「编排」变成「画流程图」，而画流程图的人最后都不画了。等真实场景逼出第四种形状，再加。

---

## 6. 需要你拍板的 8 个问题

> 下面每条都给了我的倾向，但都可以推翻。

1. **Mission 是新实体，还是给 Job 加 `parentId`？**
   我倾向**新实体**：Job 的语义是「可重复的定时/手动执行」，Mission 是「一次性的协同目标」，混在一起会让现有表单、列表、校验都变复杂。

2. **计划默认要不要人工确认？**
   我倾向**默认要**（`autoApprovePlan: false`），低风险模板可配自动。理由：计划错误的传播成本远高于确认成本。

3. **闸门放哪里？**
   我倾向「**计划一次 + 高风险节点后置**」，不做每节点审批。审批疲劳是这套东西最常见的死法。

4. **一个 Mission 统一 Pack，能接受吗？**
   这是 C3 决定的现实约束。若必须跨 Pack 并行，就得改运行时的会话级 skill 解析——那是另一个量级的工程。**先统一 Pack，跨 Pack 走串行或拆 Mission。**

5. **写冲突靠声明式 `writeScope` 够不够？要不要引入 git worktree？**
   我倾向先用 `writeScope`（便宜、可解释）。worktree 会带来合并、清理、跨仓路径等一堆新问题，等真出现「必须并行改同一片代码」再说。

6. **节点完成判定：结构化 result 够不够？**
   我倾向「**结构化 result + 可选验收节点**」。`completed=true` 是模型自报，不能单独作为解锁下游的依据；`incomplete` 默认不解锁。

7. **现有 7 个 worker subagent，要不要升级成能独立跑 run 的 agent？**
   我倾向**要**（`mode: all` + 允许作为 `job.agentId`）。否则「每个任务配适合的 agent」只能停留在提示词层面，落不到 run 上。这一步很小，但它是「数字员工」真正落地的前提。

8. **公司版怎么走：先主线验证，还是直接做双兼容设计？**
   我倾向**先主线验证 P1**，把能力边界摸清楚，再按 §0.3 打包。现在就为不确定的合并成本做设计，会拖慢验证。

9. **「agent 自主创建流程」自主到哪一步？**
   三个选项：A 只到建议；B 可生成并执行，模板由人发布；C 连模板也能自己发布。
   我倾向 **B**，并把 C 改成「agent 提议、人发布」——执行错了可以重跑，模板错了会污染后面所有任务。

10. **要不要现在就加「入口/路由」层？**
    我倾向 **v1 不做、但留位置**。BH 现在的入口是控制台 + 定时，够用；IM/PR/邮件接入是另一个量级的工程，等 Mission 跑顺了再说。

---

## 7. Demo 怎么看

打开 [demo/index.html](./demo/index.html)（单文件，无依赖）：

- **▶ 开始**：看编排器如何按并行上限派发、节点如何流转；
- 到**人工闸门**会停住，右侧抽屉里可以通过/驳回（驳回会触发重规划）；
- 点任意节点看它的 **装配（Pack / Agent / Skill / Model）、依赖、产物、run**；
- 已完成/失败节点可 **↻ 重跑此节点**（只重置它和下游，不整体重来）；
- 顶部**单任务对照**：把现在的形态和协同模式放在一起看；
- **架构说明**：三层分工和 why。

demo 是「目标形态」的示意：它按「每个节点可指派不同 Pack」画的。落地时受 C3 约束，v1 建议同一 Mission 统一 Pack——这一点在 demo 的 Mission 概览里也写了，别被画面误导。

---

## 8. 参考

- BH 现状：[`design-blend-heart/CURRENT.md`](../../CURRENT.md)
- 三份底稿：[A](./A-BH能力盘点.md) · [B](./B-已有研究-omo与hermes.md) · [C](./C-市面最佳实践.md) · [D](./D-GitHub参考方案.md)
- 关键外部来源（详见 C）：
  - [Anthropic · multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system)
  - [Anthropic · building effective agents](https://www.anthropic.com/engineering/building-effective-agents)
  - [Cognition · Don't Build Multi-Agents](https://cognition.com/blog/dont-build-multi-agents)
  - [Claude Code · agent teams](https://code.claude.com/docs/en/agent-teams)
  - [OpenAI Agents SDK · HITL](https://openai.github.io/openai-agents-python/human_in_the_loop/)
  - [LangGraph · interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)
  - [Temporal · workflow execution](https://docs.temporal.io/workflow-execution)
  - [MAST · Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657)
