# B · 已有研究消化：OmO 与 Hermes 里「编排多子任务」真正可用的机制

> 性质：**只读研究**（未修改任何代码）。日期 2026-11-22。
> 目的：为 BH「超级智能体编排多子任务」提炼机制设计，不搬产品。
> 材料：`design-blend-heart/omo-study/`（OmO 源码笔记）+ `design-blend-heart/omo/packages/team-core|omo-opencode`（关键源码下钻）+ `design-blend-heart/hermes/source/`（Hermes = Nous Research hermes-agent，Python）。
>
> **一句话结论**：两套实现真正被"跑出来"验证过的，不是「多 agent 聊天」，而是 **任务账本 + 依赖门 + 租约式认领 + 生成式委派上下文 + 完成回灌 + 人闸** 这 6 件单调的小事。BH 该抄的是这 6 件的**契约与不变量**，而不是它们的工具面、面板与 agent 编制。

---

## 0. 阅读范围、方法与缺口

| 读了 | 用途 |
|------|------|
| `omo-study/` FINAL-AGGREGATE / LEARNING / EXTRACTS / modules 05·06·09·10·11·14·18 | 已有结论与「明确不抄」清单（E-001–E-040） |
| `omo/packages/team-core/src/{types,team-tasklist/*,team-mailbox/*,team-state-store/*,team-registry/paths,team-worktree/manager,team-layout-tmux/layout}.ts` | 任务/邮箱/状态/锁/工作树第一手实现 |
| `omo/packages/omo-opencode/src/features/{team-mode/tools/tasks,team-mode/team-runtime/status,background-agent/*}.ts` + `tools/delegate-task/` | 委派契约、并发、完成通知 |
| `hermes/source/tools/{delegate_tool,async_delegation,kanban_tools,blueprints,todo_tool,approval,write_approval,clarify_tool}.py` | 委派、异步回灌、看板、审批、澄清 |
| `hermes/source/cron/{scheduler,jobs,executions}.py` | 定时/并发/执行账本 |
| `hermes/source/hermes_cli/kanban_db.py`（关键段）+ `docs/` 索引 + `AGENTS.md` | 任务内核（依赖门、认领、回收、熔断、工人上下文） |
| BH 侧：`design-blend-heart/CURRENT.md`、`blend-heart/control/{batch,continuation}`、`control/batch/runs/*.json` | 迁移落点对齐（BH 已有什么） |

**缺口（如实说明）**

1. 任务里点名的 `cron/parallel_pool.py`、`cron/execution_ledger.py` **不存在**。对应能力分散在 `cron/scheduler.py` 的 `_parallel_pool`/`_sequential_pool` 与 `cron/executions.py`（执行账本）。本文按实际文件引用。
2. `hermes/source/docs/hermes-kanban-v1-spec.pdf`（213 KB）未解析；看板语义以 `kanban_db.py` 与 `kanban_tools.py` 源码为准。
3. OmO 未遍历整树：只读 `team-core` 与 `background-agent`/`team-mode` 关键文件（符合任务约束）。

**知乎式提问索引**

| 问题 | 在哪 |
|------|------|
| Q1 任务分解与依赖 / DAG / 阻塞态 | §2.1、§3.1 |
| Q2 委派契约（上下文/隔离/结果回传）与两套差异 | §2.2–2.4、§3.3–3.4、§3.4 末对比表 |
| Q3 并发与调度（谁定并行度/资源冲突/失败收口） | §2.5、§3.5、§3.2 |
| Q4 状态与恢复（存哪/resume/防重复领取） | §2.2、§2.6、§3.2 |
| Q5 人机协同（审批/澄清/暂停接管） | §3.6 |
| Q6 可观测（tmux/mailbox/tasklist 与 UI 信息结构） | §2.6、§3.1 末 |
| Q7 反面教训与「不抄」 | §2.7、§3.7、§6.5 |

---

## 1. 一页结论：可直接迁移的 5 个机制

> 判据只有一条：**它必须是"单调的、能用文件表达、能被人审"的**。凡是靠"模型自觉"或"进程内状态"的，都排除。

### M1 · 任务账本 + 显式依赖门（唯一领取入口）

- **机制**：任务是一条记录（id/subject/description/status/owner/`blockedBy`），领取前**必须**校验"所有父任务已完成"；校验发生在**锁内**，且在真正落盘前**再校验一次**（防 TOCTOU）。
- **两套都做了**：OmO `canClaim` 先查后锁内重查（`team-tasklist/claim.ts:64` 与 `:80-83`；判定函数 `team-tasklist/dependencies.ts:3-8`）；Hermes 有**结构性不变量**——`ready → running` 前只要还有未完成父任务，就把任务**打回 todo**（`hermes_cli/kanban_db.py:3919-3943`）。
- **BH 落点**：`control/batch/runs` 之上加一层「题目录任务账本」，领取=派生一次 run。

### M2 · 租约式认领（claim = CAS + 过期时间 + 心跳）

- **机制**：认领不是布尔标记，而是 `{lock, expires_at, heartbeat_at, pid}`。过期不等于可抢：**pid 还活着就续租**；pid 活着但心跳超过上限（Hermes 1h）= 卡死，强制回收；进程已死 = 回收。
- **证据**：OmO 认领锁 300s stale + pid 存活判定（`team-core/src/team-state-store/locks.ts:153-168`）；Hermes TTL 15min（`kanban_db.py:172`）、心跳上限 1h（`:182`）、"存活则延长 / 否则回收"（`:4183-4235`）、"工人没被杀死前绝不放锁，否则会并排起第二个"（`:4228-4235`）。
- **为什么这条最重要**：它是**唯一**能防"重复领取 + 卡死拖死队列"的机制；BH 现在只有任务级锁，没有租约。

### M3 · 委派上下文由系统生成，不由父 agent 自由发挥

- **机制**：子任务拿到的是一个**模板函数**产出的上下文块（标题/正文/附件/历史尝试/父任务结果/角色历史/评论），每段都有字节上限；不是父 agent 手写的一段 prompt。
- **证据**：Hermes `build_worker_context` 的 6 段式 + 逐段 cap（`kanban_db.py:8850-8874`、常量 `:284-288`：正文 8KB、字段 4KB、评论 2KB、历史尝试 10 条、评论 30 条）。
- **BH 落点**：`topic-progress.md` 已经是桥接状态（`design-blend-heart/CURRENT.md:59`），可以直接扩成"子任务委派块"的承载。

### M4 · 结果以「新回合」回灌，而不是父轮询/睡等

- **机制**：子任务完成 → 写一条**可持久化**完成事件 → 父会话**空闲时**作为新回合注入（带 `task_id` + 结果摘要 + 取用指令）。重复投递用**去重键 + 认领令牌 + 次数上限**收口；投不出去就落 `dropped`，绝不无限重放。
- **证据**：OmO `ParentWakeNotifier`（`background-agent/parent-wake-notifier.ts:18-70`）+ 通知模板明确写「Do NOT poll」「用 `background_output(task_id=…)` 取」（`background-task-notification-template.ts:101-125`）；Hermes 复用共享 `completion_queue`（`async_delegation.py:9-29`），投递认领 CAS + 300s 租约（`:310-327`）、8 次上限后 `dropped`（`:84`、`:341-374`）。
- **BH 落点**：现有 `batch` 的 run→deliveries 已经是这条路；把它推广到"会话内子任务"即可。

### M5 · 审批/澄清单决策核：超时即拒绝，能拖就不丢

- **机制**：所有「要不要人点头」的判断走**同一个**函数；顺序固定 `bypass → 本会话已批 → 非交互环境策略 → 网关往返/CLI 提示 → 记录授权范围`；无人在场时**不会**静默放行（可 fail-closed）；用户没答 = 拒绝（"沉默不是同意"）；写类大对象**不阻塞等审**，而是**暂存**到 pending，稍后由控制台/CLI 审。
- **证据**：OmO 侧只有 `question` 工具 + 权限表（`tool-config-handler`），**没有**"超时即拒绝 / 暂存待审 / 授权范围"的统一语义，这是 Hermes 明显更强的一块；Hermes `_run_approval_gate` 是唯一决策核（`tools/approval.py:2644-2694`），"timed out without user response. Silence is not consent."（`:2788-2809`），写审批允许 `allow/blocked/stage` 三态且"只延迟、不丢弃"（`tools/write_approval.py:230-312`、`:64-67`）。

### M6 · 硬顶：并发 / 深度 / 墙钟 / 消息数 / 失败熔断（全部配置化）

| 硬顶 | OmO | Hermes |
|------|-----|--------|
| 并发 | 每 `provider/model` 默认 5，FIFO（`background-agent/concurrency.ts:25-53`）；团队默认 4 并行 / 8 成员 | `max_concurrent_children` 默认 3，**超限直接拒绝**而非排队（`async_delegation.py:556-571`）；看板 `max_spawn` 是"全板同时在跑的上限"（`kanban_db.py:7958-7964`） |
| 深度 | `DEFAULT_MAX_SUBAGENT_DEPTH=3`，沿 session lineage 反查并防环（`subagent-spawn-limits.ts:4`、`:26-69`） | `max_spawn_depth` 默认 2，超限报错并给出提额指引（`delegate_tool.py:2472-2487`） |
| 墙钟 | 团队 `max_wall_clock_minutes=120`、`max_member_turns=500`（`team-core/src/types.ts:150-156`） | 子任务默认**无**硬超时（有意），靠心跳陈旧+网关无活动收口（`delegate_tool.py:425-464`）；cron 有「无活动即中断 + 抓现场」（`cron/scheduler.py:3517-3561`） |
| 失败熔断 | 无（只有 status/error） | `consecutive_failures` 到 2 次自动 block（`kanban_db.py:6394`、`:7441-7530`）；重复 block 到 2 次转 `triage`（`:125-134`、`:5412`） |

---

## 2. OmO 机制拆解

> OmO 侧的对象定位：`team-core` 是"harness 中立的状态原语"，`features/team-mode` 是 OpenCode 适配层（约 13k LOC），`background-agent` 是单父+后台子的引擎（数千行 + 大量竞态测试）。

### 2.1 任务模型与依赖（Q1）

任务记录（Zod，`team-core/src/types.ts:104-118`）：

```ts
{ version, id, subject, description, activeForm?, status, owner?,
  blocks: string[], blockedBy: string[], metadata?, createdAt, updatedAt, claimedAt? }
```

- **状态只有 5 个**：`pending | claimed | in_progress | completed | deleted`（`types.ts:14`）。**没有 `blocked`**——"被阻塞"是**推导态**：`status=pending` 且 `canClaim()===false`。
- **id 是自增整数（字符串形式）**：`createTask` 先用 `.highwatermark` 文件取号再落盘（`team-tasklist/store.ts:34-54`），所以 id 可排序、可人读；`listTasks` 按 id 数值序返回（`team-tasklist/list.ts:65`）。
- **存储**：一任务一 JSON（`runtime/{teamRunId}/tasks/{id}.json`），claims 子目录放锁（`team-registry/paths.ts:101-123`）。`listTasks` 遍历目录并**跳过坏文件**只记日志（`list.ts:39-45`）——反过来说，坏任务会**静默消失**。
- **依赖是半成品**：
  - `canClaim` 只看 `blockedBy` 指向的任务是否 `completed`；**找不到的 blocker 视为"可领"**（`dependencies.ts:6`，`blockerTask === undefined` 就 true）。删掉父任务 = 悄悄解阻。
  - `blocks` 字段**没有任何代码维护**（`team-core/src` 全树只出现在 schema 与 test fixture），`team_task_create` 也只接收 `blockedBy`、`blocks` 恒写 `[]`（`features/team-mode/tools/tasks.ts:84-91`）。
  - **没有环检测**（对比 Hermes `_would_cycle`，`kanban_db.py:3263`）。
- **状态机单向**：`pending→claimed→in_progress→completed→deleted`，同一状态幂等，**禁止回退**（`team-tasklist/update.ts:9-27`）；`pending→in_progress` 会自动先走一次 `claim`（`:47-50`）。跨 owner 更新直接拒（`:56-58`），但工具有个 `owner` 参数实际会被这条规则顶掉（`tools/tasks.ts:126-130`）。

### 2.2 认领与防重复（Q4）

`claimTask`（`team-tasklist/claim.ts:45-96`）的次序值得逐行抄：

1. 先 `getTask` + 校验 `pending`，再 `listTasks` + `canClaim`（锁外快筛，`:58-66`）；
2. 检查 claim 锁：**若 stale 就清理，若存在就抛 `AlreadyClaimedError`**（`:68-72`）；
3. `withLock` 内**重读任务、重新判定依赖**（`:74-83`）；
4. 写 `{status: claimed, owner, claimedAt}` 原子落盘；
5. 锁的 stale 阈值 300s（`:12`）。

锁原语本身（`team-state-store/locks.ts`）：`open(path,"wx")` 建锁 + 写入 `ownerTag/pid/timestamp`（`:107-134`）、等待上限 15s（`:29`）、stale 判定 =「pid 不活 **且** 超时」（`:153-168`）、Windows 下把 `EPERM` 当"可能已存在"重试（`:81-93`）。原子写 = 临时文件 + fsync + rename（`:187-209`）。

> **这是 OmO 最值得抄的一段代码**，因为它把"Windows 上的文件锁"这件脏活写清楚了；BH 的公司环境就是 Windows。

### 2.3 委派契约：`task` / background delegate（Q2）

- 入口是 `task`（delegate）与 `call_omo_agent`；`task` 支持 `category`（走 Junior）或 `subagent_type`；`run_in_background` 决定 sync/async（`tools/delegate-task/AGENTS.md`；模块笔记 `09-tools-task-slash.md:49-53`）。
- **传什么**：`LaunchInput` 里是 `description / prompt / agent / parentSessionId / parentMessageId / model / skills / skillContent / category / sessionPermission / fallbackChain`（`background-agent/types.ts:112-134`）。**注意：只有文本 prompt + 元数据，没有 JSON 化的"任务对象"传递**——任务对象在 team mode 那条线里才存在。
- **隔离**：一个子 = 一个**新 OpenCode session**（`spawner.ts` 建 session）+ 可选 per-member `git worktree add --detach`（`team-core/src/team-worktree/manager.ts:42-63`）。**没有进程级沙箱**，隔离靠 session + 工作目录。
- **结果怎么回**：`session.idle` **且** 消息数稳定 ≥10s 才算完成（模块笔记 `10-background-delegate.md:41`），然后 `ParentWakeNotifier` 往父会话注入 `<system-reminder>`，父再调 `background_output(task_id)` 取正文（`background-task-notification-template.ts:101-125`）。
- **强制协议**：父有活跃子任务时，`tool.execute.before` **禁止纯 sleep 轮询**（`omo-study/EXTRACTS.md:17`、`:143-145`）。

### 2.4 完成回灌的工程细节（真正难的地方）

`ParentWakeNotifier` 不是一个函数，而是四件套：`pendingQueue`（待投）、`dispatchedTracker`（已投但未确认）、`sessionInspector`（父是否正在忙/正在工具调用/刚有用户消息）、`flushRunner`（`:18-70`）。"投了但失败"要能**回收重投**，且"投递后助手已经产出"就**忽略晚到的失败**（`:127-140`）。

> 这块的复杂度就是"父子并发"的税。BH 若只做"单写者 + 队列"，可以绕开大半。

### 2.5 并发、深度与配额（Q3）

- 并发 key = `provider/model`，FIFO 队列，默认 5（`concurrency.ts:25-53`）；`release()` 直接把槽位**交接**给下一个等待者而不是先减后加（`:87-109`），并有 `settled` 标记防双解（`:9-14`）。
- 深度：沿 `session.parentID` 反查 lineage、检测环、超限**拒绝并给出"继续用已有子会话"的指引**（`subagent-spawn-limits.ts:26-81`）。
- **谁定并行度**：OmO 是**引擎定**（配置 + 队列），模型只能提任务不能提并发。这一点非常关键：BH 也应该把并行度放在控制面，而不是"prompt 里劝模型少并行"。

### 2.6 团队/邮箱/tmux：它算不算"可视化"？（Q6）

- **mailbox**：`MessageSchema`（`from/to/kind/body≤32KB/summary/references/correlationId`，`types.ts:90-102`）；一次投递 = 把未读消息包成 `<peer_message ...>` 注入（`team-mailbox/poll.ts:22-42`），用 `lastInjectedTurnMarker` + `pendingInjectedMessageIds` 防同一回合重复注入（`:60-72`），`ack` 后 `rename` 进 `inbox/processed/`（`team-mailbox/ack.ts:7-40`），读取侧再加一把 consumer 锁（`consumer-lease.ts:12-26`）。
- **tasklist**：见 §2.1；`team_status` 把"成员未读数 / 任务分状态计数 / 并发 running+queued / bounds / 僵死锁列表"合成一个对象（`features/team-mode/team-runtime/status.ts:12-43`、`:102-158`）。
- **tmux**：`tmux_visualization` 开时，每个成员一个 pane，跑 `opencode attach <serverUrl> --session <sid> --dir <worktree>`（`team-layout-tmux/layout.ts:48-56`）；**tmux 不可用不阻断建队**（`omo-study/modules/11-team-mode.md:56`）。
- **结论**：**它是"可视化"，但可视化的本质是那份 `team_status` 结构，不是 tmux**。BH 该抄的是这个信息结构（§5.4 的 UI 卡），不是 pane。

### 2.7 OmO 侧缺口与失败点（Q7-OmO）

| 缺口 | 证据 | 对 BH 的教训 |
|------|------|-------------|
| `blocks` 反向边从不维护 | `team-core/src` 仅 schema 出现 | 依赖要么**双向维护**，要么**只存一份**（推荐只存 parent 边，反向现算） |
| 悬空 blocker = 自动解阻 | `dependencies.ts:6` | 依赖边必须做**存在性校验**（写入时拒） |
| 无环检测 | 全树无 `cycle` | 写入依赖时做环检查（Hermes `_would_cycle`） |
| 没有 `blocked` 态 | `types.ts:14` | 人都看不见"为什么卡住"，只能靠模型自己说；BH 需要显式 `blocked` + reason |
| 状态只能前进 | `update.ts:9-15` | 失败重试没有"回 ready"的合法路径，只能新建任务 |
| 坏 JSON 静默跳过 | `list.ts:39-45` | 坏记录要进"需人工处理"清单，不能静默 |
| 文档与实现漂移 | `team-core/AGENTS.md` 写 `tasklist.jsonl` / `mailbox/*.jsonl`，实际是 `tasks/{id}.json` + `inboxes/{member}/*.json`（`paths.ts:93-123`） | BH 文档必须带"证据行号"，否则半年后就是传说 |
| 两套并行系统 | `task`（委派）与 team mode 并存，靠 prompt 引导模型选（`modules/11-team-mode.md:95`） | **不要**给模型两个都能"派活"的工具 |

---

## 3. Hermes 机制拆解

> Hermes 的定位是"个人助理 OS"：多平台网关 + 学习闭环 + cron + 看板。它对 BH 的价值在 **kanban 任务内核**与 **delegate/approval 的工程契约**，不在它的产品面。

### 3.1 Kanban：9 态任务内核（Q1）

**状态**：`triage | todo | scheduled | ready | running | blocked | review | done | archived`（`hermes_cli/kanban_db.py:102`）。

**表结构（要点）**（`kanban_db.py:1109-1249`）：

```sql
tasks(id PK, title, body, assignee, status, priority, created_by, created_at,
      started_at, completed_at,
      workspace_kind default 'scratch', workspace_path, branch_name, project_id,
      claim_lock, claim_expires, tenant, result, idempotency_key,
      consecutive_failures, worker_pid, last_failure_error, max_runtime_seconds,
      last_heartbeat_at, current_run_id,
      skills, model_override, provider_override, max_retries, goal_mode, goal_max_turns,
      session_id, block_kind, block_recurrences)
task_links(parent_id, child_id)          -- 依赖边（DAG）
task_runs(id, task_id, profile, status, claim_lock, claim_expires, worker_pid,
          max_runtime_seconds, last_heartbeat_at, started_at, ended_at,
          outcome, summary, metadata, error)
task_comments / task_events / task_attachments / kanban_notify_subs
```

**依赖门（有两道）**：

1. `recompute_ready()`：把所有 `todo`（以及"被纯依赖阻塞"的 `blocked`）中"父都 `done/archived`"的提升为 `ready`，并写 `promoted` 事件（`:3812-3896`）；父未完成的 `blocked` 会自动恢复，**但**①最近一次 block 是工人主动 `kanban_block` 的（sticky）不动，②失败计数已到上限的不动（`:3852-3883`）。
2. `claim_task()`：`ready → running` 时**再查一次**父状态，若发现父没完就**打回 todo** 并记 `claim_rejected{reason:"parents_not_done"}`（`:3919-3943`）。这就是"结构性不变量"的写法：**不信任上游 promote，自己在唯一写入点兜底**。

**typed block**：`block_kind ∈ {dependency, needs_input, capability, transient}`（`:125`）。`dependency` 不进 `blocked`（留在 todo 等父），其余进 `blocked` 等人类（`:1184-1189` 注释 + `:682-757`）。重复同因 block 计数到 2 就转 `triage`，防"解阻→再阻"的无限循环（`:134`、`:5412`）。

**review 态**：另有 `claim_review_task`（`:4025`），即"完成也需要一次认领复核"。

**对 BH 的启发**：`triage` 这个态非常值钱——**"这任务没人能定义清楚"必须有地方去**，否则它会永远在 todo 里被反复领取。BH 可以叫 `blocked:spec` 或独立 `needs-spec`。

### 3.2 认领与回收：租约的完整生命周期（Q3/Q4）

| 环节 | 实现 | 证据 |
|------|------|------|
| 认领 | `UPDATE ... WHERE status='ready' AND claim_lock IS NULL`，检查 `rowcount==1`；同时插一条 `task_runs` 并把 `current_run_id` 指过去 | `:3964-4014` |
| 续租 | `heartbeat_claim` 延长 TTL + `heartbeat_worker` 记心跳；**只刷一个不够**（注释明确说只刷 worker 会被 release 逻辑回收） | `:760-808`（工具层）、`:4100-4130` |
| 自动心跳 | 把"运行时有 API 活动"桥接成板级心跳，避免"模型在长思考、没有工具调用 → 无显式心跳 → 被回收"的假死 | `kanban_tools.py:207-288` |
| 回收 | 过期任务：pid 活且心跳不陈旧 → **续租**；pid 活但心跳 >1h → 强制回收；pid 死 → 终止进程后回收；**工人没死透就绝不放锁**，延后一轮再试 | `:4161-4274` |
| 崩溃/超时 | `detect_crashed_workers` / `detect_stale_running` / `enforce_max_runtime` 三条独立收口 | `:6839`、`:6960`、`:7171` |
| 熔断 | 统一走 `_record_task_failure`，所有非成功结局（spawn 失败/崩溃/超时）都计一个 `consecutive_failures`，只有成功清零 | `:7441-7498` |

### 3.3 委派契约：`delegate_task`（Q2）

形状（`tools/delegate_tool.py:2425-2447`）：

- **单发**：`goal` + `context` + `role`；
- **批量**：`tasks: [{goal, context, role}]`，数量上限就是并发上限，超了**直接报错并给三条出路**（减任务/拆调用/提配置，`:2516-2531`）；
- **后台**：`background=true`，整批当作**一个 async 单元**（`:2463-2469`）。

上下文与隔离：

- 子 agent 拿到的是**系统拼的** system prompt：`YOUR TASK` / `CONTEXT` / `WORKSPACE PATH` / "总结请精简，你的回复会作为摘要回父"（`:661-704`）；
- `role=orchestrator` 时额外附"何时该再委派/何时不该/你在第几层/上限多少"，并且**按真实配置生成**（不让模型脑补能力，`:705-735`）；
- 子 agent 构造时 `skip_context_files=True, skip_memory=True`，不继承父的 AGENTS/记忆（`:1382-1383`）——**"干净的上下文"是刻意的隔离选择**；
- `leaf` 角色通过**工具集剥离**禁止 `delegate_task/clarify/memory/send_message/cronjob`（`:766-804`，根因在 `DELEGATE_BLOCKED_TOOLS`）；
- 深度：`_delegate_depth` 逐层 +1，超 `max_spawn_depth` 直接拒（`:2474-2487`、`:1409`）。

**结果收口（非常值得抄）**：

- 子返回摘要 → 父按**剩余上下文余量**动态分配每条摘要的字符预算（`:1695-1732`），超预算就 **head 75% + tail 25% + 溢出落盘**，并在文里写明 `read_file offset=` 怎么翻（`:1640-1692`）；
- 多子批量统一 `_apply_summary_budget`，保证"N 条摘要不会一起把父窗口打爆"（`:1735+`）；
- 子超时/异常先 `interrupt()` 再抓现场：0 次 API 调用的挂死会 dump 线程栈到文件（`:2013-2054`）；
- 全程有 `DelegateEvent` 事件流（`delegate.task_spawned/progress/completed...`）供 TUI/网关消费（`:624-653`）。

### 3.4 异步完成回灌：durable + 投递认领（Q2 差异核心）

`async_delegation.py` 的设计才是有意思的部分：

| 设计点 | 做法 | 证据 |
|--------|------|------|
| 为什么不自己造轮子 | 复用共享 `completion_queue`：**完成事件作为新回合**出现，绝不插在"工具结果与助手消息之间"（保持 role 交替 + prompt cache 不破） | `:9-29` |
| 持久化 | SQLite `state.db.async_delegations`：`state / event_json / result_json / delivery_state / delivery_attempts / owner_pid / owner_started_at / delivery_claim` | `:88-129` |
| 重启恢复 | `recover_abandoned_delegations()`：**只有证明 owner 进程已死**才把 `running/finalizing` 标 `unknown`（`pid + 进程启动时间`双校验，防 pid 复用） | `:224-268` |
| 重放 | `restore_undelivered_completions()`：只重放 `pending`，且打 `restored=True`，让"没有归属证明"的消费者不敢认领（防新会话领走死会话的结果） | `:271-295` |
| 防重复投递 | `claim_completion_delivery` 用 `delivery_claim + 300s` 做 CAS；成功投递要 `complete_completion_delivery` 回写 | `:310-339` |
| 投不出去 | 8 次后 `dropped`（仍可查询），并释放 claim 让别人重试 | `:84`、`:341-396` |
| 容量 | 满则**拒绝**并告知"等结果自己回来 / 改用同步 / 提配置"，**不排队** | `:556-571` |
| 顺序 | 先 `finalizing` → 落库 → 入队 → 才标终态；"别在写库前把状态翻成完成" | `:615-635` |
| 会话归属 | 三条选择器（UI session / gateway session_key / parent_session_id），会话结束就中断其名下所有后台子任务 | `:925-978` |

**与 OmO background delegate 的差异（一张表）**

| 维度 | OmO | Hermes |
|------|-----|--------|
| 完成信号 | `session.idle` ∧ 消息稳定 10s（双信号防早完成） | 子进程/线程真返回（同步语义），完成事件入队列 |
| 回传通道 | 注入父会话 `<system-reminder>` + 父调 `background_output` | 共享 completion_queue → 新回合（带完整任务源块） |
| 持久性 | 进程内 manager 状态（session 在宿主那侧） | SQLite 持久化 + 重启恢复 + 投递认领 |
| 去重 | turn marker + pending 队列 + dispatched 追踪 | delivery_claim CAS + attempts 上限 |
| 并发 | per-model FIFO 队列（**排队**） | 全局上限，**拒绝**而非排队 |
| 失败语义 | error/cancelled/interrupt + fallback retry | failed/unknown/dropped + 熔断计数 |
| 隔离 | 新 session（+ 可选 worktree） | 新 AIAgent + skip_context_files/skip_memory（+ 可选独立 terminal/kanban workspace） |

> **结论**：OmO 赢在"父会话协议"（禁 sleep、双信号），Hermes 赢在"结果不会丢"（durable delivery）。BH 应该合起来：**双信号触发 + durable 事件 + 投递认领**，但规模只做单机单进程，不需要 SQLite 的恢复矩阵。

### 3.5 cron：at-most-once + 执行账本 + 并发/串行分区（Q3）

- **先推进 `next_run_at` 再执行**，保证 at-most-once（`cron/scheduler.py:4028-4034`）；
- **tick 锁**：跨平台 `fcntl.flock` / `msvcrt.locking`，非阻塞，抢不到就跳过本轮（`:4000-4007`、`:4224-4231`）；
- **再入保护**：`_running_job_ids` + `_submit_with_guard`，同一 job 上一轮没跑完就不重复提交（`:4082-4105`）；
- **执行账本**（`cron/executions.py`）：`claimed → running → completed/failed`，终态**不可改写**；"账本不是重试队列"；只有**证明 owner 进程已死**才标 `unknown`（`:1-6`、`:135-181`）；
- **资源冲突的显式处理**：`workdir` 任务会改进程级 `TERMINAL_CWD`，所以**这类任务全部丢进单线程池串行**，其余进并行池；另有进程内锁防并行任务看到被改写的 cwd（`:4070-4077`）；
- **失败收口**：无活动超时 → 抓 `get_activity_summary()` 现场（最后活动/工具/迭代数）→ `interrupt()` → 抛 TimeoutError（`:3517-3561`）；
- **一次性任务的租约**：`run_claim` + TTL + `heartbeat_run_claim(expected_owner=...)`（`cron/jobs.py:1673-1699`、`scheduler.py:3452-3516`）。

> 这段对 BH **直接可用**：BH 的 `control/batch` 已经有 `runs/`、`deliveries/`、`diagnostics`（见 §4 表），缺的正是"at-most-once 的顺序"与"workdir 类任务串行"的显式分区。

### 3.6 人机协同：审批 / 写审批 / 澄清 / 暂停接管（Q5）

**(a) 审批单核**（`tools/approval.py`）

- 模式：`manual | smart | off`（`:2425-2452`），超时默认 300s（`:2493-2504`）；
- **硬黑名单在门之前**（`detect_hardline_command`），门只处理"可恢复的那层"（`:2695-2699` 注释）；
- 顺序：`yolo → 本会话已批 → 无人在场策略（cron deny / 非交互 fail-closed）→ 网关往返或 CLI 提示 → 记录 once/session/always + 永久白名单`（`:2698-2860`）；
- 网关无回调时：**排队成 pending**，返回 `approval_required`，让用户稍后 `/approve`（`:2819-2836`）；
- 拒绝话术写死"**不要再试、不要换说法、不要换路径达成同一目的**"（`:2800-2805`）——这是给模型的硬约束，比"请勿"有效得多；
- 容器后端（docker/ssh/modal/…）隔离足够时**跳过**审批（`:2863-2873`），但 docker 挂了宿主目录就不跳过。

**(b) 写审批：能拖就不丢**（`tools/write_approval.py`）

- 三态 `allow | blocked | stage`；**没有"永久拒绝"这个配置态**（`:64-67`）；
- 后台线程/网关/脚本这类"没人能立刻答"的场景一律 **stage**（`:110-151`，原子写 `pending/{memory,skills}/{id}.json`）；
- 前台 CLI 才 inline 弹；且**直接调回调**而不是走 `input()` 兜底，prompt 崩了就回退到 stage（`:315-381`）；
- 审阅面：记忆显示全文，技能显示"一句话摘要 + diff 逃生口"（大小不对称的处理，`:26-40`、`:388-416`）。

**(c) 澄清门**（`tools/clarify_tool.py`）：最多 4 个选项，UI 自动追加"Other"，schema 里明确写"选项只放 `choices`，不要写进 question，否则用户点不了"（`:20`、`:125-175`）。**这是 prompt/工具面设计的细节，不是架构**，但直接影响成功率。

**(d) 暂停/接管**：`set_spawn_paused()` 全局冻结新委派（不动已在跑的子），通过 TUI `/agents` 的 `p` 或 RPC 清除（`delegate_tool.py:152-166`、`:2451-2458`）；`interrupt_subagent(id)` / `list_active_subagents()` 供人按 id 干预（`:182-217`）；`interrupt_all` / `interrupt_for_session` 用于 `/stop` 与会话结束（`async_delegation.py:897-978`）。

### 3.7 Hermes 侧缺口与代价（Q7-Hermes）

| 问题 | 证据 | 教训 |
|------|------|------|
| 内核体量已经很大 | `kanban_db.py` ≈9.7k 行、`approval.py` ≈4k 行、`delegate_tool.py` ≈3.7k 行 | 单文件数千行是"机制都想要"的结果；BH 必须设机制预算 |
| DB 自愈代码占比惊人 | 损坏备份/索引重建/表漂移重建/WAL checkpoint（`:1571-2032`、`:2519-2593`） | sqlite 有代价；BH 文件优先可绕开大半 |
| 安全正则军备竞赛 | `approval.py` 大量 shell 解析/deobfuscation（`:1126-1987`） | BH 不该做"危险命令识别"，该做"能力/路径白名单 + 人闸" |
| 多个"隐藏能力"层（board/tenant/profile） | 三层隔离语义（`AGENTS.md` 的 kanban 段） | 对 BH 是纯负担 |
| 状态面过多 | 9 态 + run 态 7 种 + 投递态 3 种 + failure 计数 + block 计数 | 状态数量必须与"谁来处理"一一对应，否则是噪音 |
| `docs` 与实现同样有漂移风险 | 如 cron 并行/账本的实际位置与直觉命名不符（见 §0 缺口） | 文档必须带 file:line |

---

## 4. 对 BH 的迁移建议（保留 / 改造 / 放弃）

> 前置约束（来自 `AGENTS.md` 与本仓现状）：BH 是**方法 Pack 底座**，不是 agent OS；公司侧是 **Windows + 内网 + 邮件流转**；产物只进 Pack `output`；已有 `control/batch`（jobs/runs/deliveries + diagnostics）、`control/continuation`（弱续办）、`topic-progress.md`、`token-meter`、`bh-web` 控制台。

### 4.1 三列表

| 处置 | 机制 | 来源 | 在 BH 的形态 |
|------|------|------|--------------|
| **保留** | 任务账本 + 显式依赖门（领取前校验 + 锁内重查） | OmO `claim.ts:58-83`、`dependencies.ts:3-8`；Hermes `kanban_db.py:3919-3943` | 题目录 `task-ledger.json`（或 `control/topics/<topicId>/tasks/`），领取时校验父任务 `done` |
| **保留** | 租约式认领（lock + expires + heartbeat + pid 存活判定） | OmO `locks.ts:107-168`；Hermes `kanban_db.py:4131-4274` | 复用 BH 现有 run 的 `lastHeartbeatAt`，加 `claimExpiresAt` / `ownerPid` |
| **保留** | append-only 执行记录（一次尝试 = 一条 run） | Hermes `cron/executions.py:99-181` | 已有 `control/batch/runs/*.json`（字段已够：`attempt`/`diagnostics`/`lastHeartbeatAt`），推广到会话内子任务 |
| **保留** | 委派上下文由模板生成 + 每段字节上限 | Hermes `build_worker_context`（`kanban_db.py:8850-8874`） | 新增 `bh-delegate-context-lib`：输入 task + 父结果 + topic summary，输出固定 6 段 |
| **保留** | 完成回灌 = 新回合 + 去重键 + 投递认领 + 次数上限 | OmO parent-wake；Hermes `async_delegation.py:310-396` | 复用 batch 的 deliveries；会话内用"完成即写 run 终态 + 待注入队列" |
| **保留** | 审批/澄清单决策核（超时=拒绝；能拖不丢） | Hermes `approval.py:2644-2860`、`write_approval.py:230-312` | `bh-approval-lib`：由控制台「待审」页承载 stage 队列 |
| **改造** | 9 态 → **6 态**（`todo/ready/running/blocked/review/done` + `cancelled`） | Hermes `kanban_db.py:102` | 去掉 `scheduled`（由 batch job 承担）、`triage`（并入 `blocked` 且 `blockKind=spec`，控制台单列）、`archived`（Pack output 归档语义） |
| **改造** | SQLite → **文件优先**（JSON 记录 + JSONL 事件） | Hermes 全篇 sqlite | Windows + 邮件流转 + 可审计；并发>1 且出现争用时再考虑单文件 sqlite（并抄 OmO 的锁而不是 Hermes 的 WAL 自愈） |
| **改造** | 并行度由**控制面**决定，不由模型决定 | OmO `concurrency.ts`；Hermes `max_concurrent_children` | 写进 `registry/system-capabilities.yaml` + 控制台可调；prompt 只声明"你有 N 个槽位" |
| **改造** | 危险命令识别 → **能力白名单 + 路径 jail + 人闸** | 反例 `approval.py:1126-1987` | BH 已有 `MUST NOT` 路径红线思路，扩成机器可校验的 allowlist |
| **改造** | 看板/邮箱 → **单写者 + lead→worker 单向交接** | OmO 对等 mailbox | 不做对等成员；worker 只回"结果 + 阻塞原因"，不互相发消息 |
| **放弃** | Team Mode 12 工具 + tmux pane + 成员资格表 | `omo-study/modules/11-team-mode.md`、`18-bh-crosswalk.md:73` | 编制与预算都不成立；「资格表」思想可留（谁能被委派），工具面不要 |
| **放弃** | 全量 BackgroundManager（per-model 并发一等公民 + 数千行竞态） | `background-agent/manager.ts` | BH 单机单进程；按 §4.2 的最小队列实现 |
| **放弃** | Hermes 的 board / tenant / profile 三层隔离 | `AGENTS.md` kanban 段 | 公司场景一个 Pack 一个题目录，够用 |
| **放弃** | 9 态 + run 7 态 + 投递 3 态 的全量状态机 | `kanban_db.py:102`、`:1235-1245` | 状态越多越没人看；BH 用 6 态 + 4 种 run 结局（success/failed/timeout/aborted） |
| **放弃** | 巨型 prompt 变体 / 56 hooks / 多 harness / `.omo` 状态宇宙 | `18-bh-crosswalk.md:67-74` | 与原研究结论一致，**本仓尤其不要另起状态根** |
| **放弃** | 默认自动续跑 / 默认 ultrawork | `18-bh-crosswalk.md:70-72`；`14-ultrawork-loops.md` | 公司交付要人闸；续跑保持 `control/continuation` 的弱催办（`max_nudges=10`、`cooldown=45s`、`clear_on_user_message`） |
| **放弃** | 蓝图（blueprint）= 技能 + 定时 的包装 | `blueprints.py:1-30` | 它**不是**任务分解机制；BH 的"任务模板"应落在 Pack，不要造第二套对象 |

### 4.2 与 BH 现状的落点映射

| BH 已有 | 可直接复用 | 需要补的 |
|---------|-----------|----------|
| `control/batch/jobs.yaml` + `runs/*.json` + `deliveries/` | run 记录（含 `attempt`/`diagnostics`/`lastHeartbeatAt`/`deliveryPath`/`logPath`） | `claimExpiresAt` / `ownerPid` / `parentTaskId` / `consecutiveFailures` |
| `control/batch/runs` 的 `batch_completion` 输出契约（`{completed, summary, artifacts, blocked_reason, open_question}`） | **就是"子任务回传协议"的雏形**，比 OmO 的裸 prompt 更结构化 | 明确定义"子任务必须按此 JSON 收口"，并在工具层校验 |
| `control/continuation`（弱催办） | 续跑闸门（次数/冷却/用户打断即停） | 与"有活跃子任务时禁止催办"互斥（对齐 OmO 的 `hasActiveChildTasks`） |
| `topic-progress.md`（summary/next/native_hint） | 人可读的进度桥 | 增加"任务树摘要"段（由 ledger 生成，不手写） |
| `bh-web` 控制台 | 观测面 | 新增「任务板 + 待审队列」两页（信息结构见 §5.4） |
| `token-meter` | 成本归因 | 按 `taskId` 归因子任务成本（已有 `taskId` 过滤维度） |

### 4.3 分阶段（建议，不是决议）

| 阶段 | 做什么 | 完成判据 |
|------|--------|----------|
| P0（先写 spec） | 只落 **M1+M2+M6** 的不变量与数据模型；`bh-doctor` 加"账本一致性"检查 | 能对一份手写 ledger 做：依赖门校验、重复领取拒绝、租约过期回收、并发/深度上限 |
| P1 | 委派上下文模板（M3）+ 完成回灌（M4）接入 batch 的 run/delivery 通道 | 一个主题能拆 3 个子任务并行跑，全部结果落回题目录，坏结果不丢 |
| P2 | 审批/澄清 stage 队列（M5）+ 控制台两页 | 危险动作在无人在场时**默认拒绝**；待审项重启后仍在 |
| P3（观察） | 是否需要在同一题目录内串行化"同文件写" | 只有真实撞文件时才做；不要提前造 worktree 编排 |

---

## 5. 数据模型草图（任务 / 依赖 / 委派 / 状态）

> 草图，不落地。落地前先出 `design-blend-heart/specs/` 文档。**状态根不新开**：任务账本跟随题目录（与 `topic-progress.md` 同级），执行记录复用 `control/batch/runs/`。

### 5.1 任务（`<题目录>/task-ledger.json` 中的一项）

```jsonc
{
  "id": "t-01J8Z3",            // 稳定、可排序；人读用 seq
  "seq": 3,
  "title": "整理三方接口差异",
  "spec": {
    "kind": "research",         // research | doc | code | ops
    "outputRoot": "…/design-docs/<pack>/<topic>/",  // 只允许 Pack output
    "acceptance": ["差异表落盘", "列出待确认问题"]
  },
  "status": "ready",            // todo | ready | running | blocked | review | done | cancelled
  "owner": { "kind": "agent", "name": "bh-worker", "sessionId": "ses_…" },
  "deps": { "parents": ["t-01J8Y9"], "children": [] },   // 只存 parent 边，children 现算
  "claim": {                    // 存在即已认领；缺失 = 未认领
    "lock": "host:pid:uuid",
    "ownerPid": 12345,
    "expiresAt": "2026-11-22T10:15:00Z",
    "heartbeatAt": "2026-11-22T10:03:00Z"
  },
  "budget": { "maxTurns": 40, "maxMinutes": 30, "maxTokens": 200000 },
  "failure": { "consecutive": 0, "limit": 2, "lastOutcome": null, "lastError": null },
  "block": { "kind": null, "reason": null, "recurrences": 0 },  // kind: dependency|needs_input|capability|transient|spec
  "createdAt": "…", "updatedAt": "…", "completedAt": null
}
```

### 5.2 依赖与门（不变量，而非代码）

```text
D1  一条边只存 (parent_id, child_id)，children 由现算得出（防双向漂移）
D2  写入边时必须：父存在、自身不是父、无环
D3  ready 判定 = 所有 parent ∈ {done, cancelled?}；cancelled 是否解阻需显式配置，默认不解
D4  claim 时必须在锁内复算 D3；不满足则回 todo 并记事件（不信任 promote）
D5  blocked(kind=dependency) 不占 blocked 态：留 todo，等父完成自动 promote
D6  其余 block kind 进 blocked，只有显式 unblock 才出（sticky）
D7  同因 block 累计 ≥2 → 转 blocked(kind=spec) 待人工，禁止自动再试
```

### 5.3 委派 / 执行记录（复用 `control/batch/runs/run-<ts>-<id>.json`）

```jsonc
{
  "id": "run-20261122-101500-3f9a",
  "taskId": "t-01J8Z3",
  "parentRunId": null,
  "attempt": 1,
  "trigger": "delegate",          // cron | delegate | manual | retry
  "status": "running",            // running | success | failed | timeout | aborted | blocked
  "dispatch": {                   // 委派契约快照（审计用）
    "contextTemplate": "bh-delegate-v1",
    "toolset": ["read", "write-doc", "bash"],
    "skills": ["topic-progress"],
    "model": "…",
    "workerDepth": 1,
    "maxSpawnDepth": 2
  },
  "startedAt": "…", "lastHeartbeatAt": "…", "finishedAt": null,
  "timeoutMs": 1800000,
  "sessionId": "ses_…",
  "diagnostics": { "durationMs": null, "lastTool": "", "noProgressMs": 0 },
  "result": {                     // 子任务必须按此收口，工具层校验
    "completed": null, "summary": null, "artifacts": [],
    "blocked_reason": null, "open_question": null
  },
  "delivery": { "state": "pending", "attempts": 0, "claimedBy": null, "path": null },
  "error": null
}
```

> `result` 的五个字段直接来自 BH 现有 `batch_completion` 契约（`control/batch/runs/*.json` 的 `outputText`），**不需要发明新协议**。

### 5.4 运行时与目录（建议布局）

```text
<题目录>/                        # 与 topic-progress.md 同级
  task-ledger.json               # 所有任务 + 依赖边（单写者）
  task-events.jsonl              # append-only: created/promoted/claimed/heartbeat/
                                 #   blocked/unblocked/completed/reclaimed/failed
  delegate/<taskId>/<runId>/     # 委派上下文快照 + 摘要溢出（对应 Hermes head/tail spill）
control/batch/runs/<runId>.json  # 执行记录（沿用）
control/batch/runs/<runId>/run.log
control/batch/deliveries/<jobId>/<runId>.txt
control/approvals/pending/<id>.json   # stage-not-drop 的待审队列
```

### 5.5 状态机（6 态 + 结局）

| 从 | 到 | 条件 | 谁来做 |
|----|----|------|--------|
| todo | ready | 所有父 done | supervisor（可被 claim 时复算覆盖） |
| todo/ready | blocked | 工人主动 block（非 dependency）或熔断 | worker / supervisor |
| ready | running | CAS 成功（`claim` 为空 + D4 复核通过） | supervisor/worker |
| running | review | 产出需人看（可选，默认走 done） | worker |
| running | ready | 租约过期且工人不可证明存活 | supervisor |
| running | blocked | 连续失败达上限 | supervisor |
| review | done | 人/复核通过 | human |
| 任意 | cancelled | 人工取消 | human |
| done | （终态） | 不可改写；重做=新任务 | — |

### 5.6 不变量清单（可直接写进 `bh-doctor`）

```text
I1  一条 run 只能被一个 claim lock 覆盖；同一 task 不得并排两个 running run
I2  租约过期 ≠ 可抢：pid 存活则续租；pid 活但心跳 > 上限则弃养并回收
I3  工人未被确认终止前，绝不放锁（防并排起第二个）
I4  终态不可改写；失败重试只能新建 attempt/run
I5  所有非成功结局统一计 consecutiveFailures，只有成功清零
I6  委派上下文只能由模板生成；禁止父 agent 直接把整段历史塞给子
I7  子结果必须能按 {completed, summary, artifacts, blocked_reason, open_question} 解析
I8  完成回灌必须可去重（runId 为键）、可限次（≤N）、可终态 drop
I9  有活跃子任务时：禁 sleep 轮询、禁自动续办
I10 无人在场时，审批默认拒绝；能暂存就不要阻塞
I11 一切硬顶（并发/深度/墙钟/轮次）来自配置，不来自 prompt
```

---

## 6. 风险与成本

### 6.1 复杂度账单（照抄会直接压垮 BH 的维护面）

| 模块 | 体量 | 与 BH 的关系 |
|------|------|-------------|
| OmO `team-core` | 78 个 TS 文件 / 6 大原语 | 只借 `locks.ts` + `claim.ts` 思路 |
| OmO `features/team-mode` | ~13k LOC | 不借 |
| OmO `background-agent` | 45 个非测试文件，含 20+ 竞态测试 | 只借"双信号 + 禁 sleep + 深度硬顶" |
| Hermes `kanban_db.py` | ≈9.7k 行（含 ~1k 行 DB 自愈） | 只借 `recompute_ready` / `claim_task` / `release_stale_claims` / `_record_task_failure` |
| Hermes `approval.py` | ≈4k 行（大半是 shell 解析） | 只借 `_run_approval_gate` 的**顺序** |
| Hermes `delegate_tool.py` | ≈3.7k 行（含事件流、凭据池、live transcript） | 只借"上下文模板 + 摘要预算" |

### 6.2 已知失败点（两套都真实踩过）

1. **假死回收**：模型长思考无工具调用 → 无心跳 → 被当卡死回收（Hermes `kanban_tools.py:207-288` 专为此加桥接；OmO 用 `lastInjectedTurnMarker` 防同回合重复注入）。
2. **投递重放**：完成事件在重启后无限重放（Hermes 用 `restored` 标记 + `dropped` 终态，`:271-295`、`:341-374`）。
3. **父子竞态**：wake 注入撞上用户输入/工具执行（OmO 四件套：pending/dispatched/inspector/flush，`parent-wake-notifier.ts:18-70`）。
4. **pid 复用**：只查 pid 会把别人的进程当自己（Hermes 加 `process_started_at` 双校验，`executions.py:66-84`、`async_delegation.py:240-247`）。
5. **状态翻转早于持久化**：崩溃窗口里结果丢失（Hermes 用 `finalizing` 过渡，`async_delegation.py:615-635`）。
6. **静默丢弃**：坏 JSON/坏任务被跳过（OmO `list.ts:39-45`）→ 任务"人间蒸发"。
7. **平台锁差异**：`fcntl` vs `msvcrt` vs `EPERM`（OmO `locks.ts:81-93`；Hermes `scheduler.py:25-33`、`:4000-4007`）。**BH 在公司 Windows 环境必须先验证这一点。**

### 6.3 成本与配额

- 每个并行子在**独立付费**：Hermes 在并发>10 时专门 warn"成本线性增长"（`delegate_tool.py:368-376`）；OmO team 默认 4 并行 / 8 成员（`types.ts:150-156`）。
- 上下文膨胀的方向是"**结果回传**"而非"任务下发"：Hermes 因此给摘要做动态预算 + 落盘（`:1695-1744`）。
- prompt cache：Hermes 的硬约束（"不破缓存、不中途换工具集"）意味着**子任务不能改写父的 history**——BH 若走"完成事件注入新回合"，天然符合。
- 观测成本：BH 已有 `token-meter` 的 `taskId` 维度，务必把 `runId` 也接进去，否则并行后无法归因。

### 6.4 Windows / 公司环境特有风险

| 风险 | 说明 | 缓解 |
|------|------|------|
| 文件锁语义 | Windows 删除/重命名被占用文件会 `EPERM`，`rename` 覆盖也可能失败 | 抄 OmO：锁文件 + 重试 + 把 `EPERM` 当"存在"；`atomicWrite` 用 `rename` 前先确认临时文件 fsync |
| 进程存活判定 | `process.kill(pid,0)` 在 Windows 上对已退出 PID 可能仍成功 | 加"进程启动时间"或"锁内时间戳 + 心跳"双判据（Hermes 做法） |
| 长路径 / 中文路径 | 题目录名可能含中文 | 账本内一律存**相对题目录**的路径；绝对路径只在运行时拼 |
| 无 bash 依赖 | 公司侧无 PowerShell、不能装依赖 | 锁/账本/校验全部走 Node 内置模块，不引第三方 |
| 邮件流转的交付包 | 新机制若新增文件，必须进 MANIFEST | §5.4 的目录尽量落在既有 `control/` 下，减少交付面 |

### 6.5 明确不抄（与 `18-bh-crosswalk.md` 对齐并补充）

原研究已列的：整仓 OmO 依赖、默认 ultrawork + 强 continuation、Codex Light 并行线、上帝 JSONC 取代 `packs.yaml`、Team Mode / tmux。

本报告补充（基于源码而非笔记）：

1. **不做 agent 间对等通信**（OmO mailbox 的 5 种消息 kind 全是协议税，BH 只有"结果/阻塞"两种语义）。
2. **不做多 board / tenant / profile 三层隔离**（Hermes 用 3 层是为了 SaaS 化，BH 一个题目录一个 Pack）。
3. **不做危险命令识别的正则军备**（Hermes 4k 行里大半是 shell 解析；BH 用能力白名单 + 人闸）。
4. **不做 SQLite + 自愈**（除非并发争用真实出现）。
5. **不做"9 态 + 7 种 run 态 + 3 种投递态"的全量状态机**（状态数必须等于"有明确处理者"的数量）。
6. **不把 tmux/pane 当作编排的一部分**（OmO 自己也承认 tmux 失败不阻断——说明它是增强，不是机制）。
7. **不做"每个模型族一份编排 prompt"**（维护与评测成本极高，BH 的模型面窄得多）。

### 6.6 建议的验收方式（给后续实现）

- **单测级**：并发两次 claim 同一任务 → 一个成功一个 `already_claimed`；依赖未满足 → `blocked_by` 且事件可查；租约过期 + pid 死 → 回 ready 且 `reclaimed` 事件。
- **故障注入**：持有 claim 的进程 `kill -9` → 下一轮被回收；完成事件写库后进程崩 → 重启后只投一次。
- **契约级**：给一个"必须并行 3 子任务"的真实题目，检查结果是否 100% 落在题目录、`task-ledger.json` 与 `runs/` 是否自洽、`bh-doctor` 是否零告警。
- **人闸级**：无人在场时触发需审批动作 → 必须被拒且可重放；控制台待审页重启后条目仍在。

---

## 7. 附：本文引用的关键锚点（便于复核）

| 主题 | 锚点 |
|------|------|
| OmO 任务 schema | `design-blend-heart/omo/packages/team-core/src/types.ts:104-118` |
| OmO 状态集 | 同上 `:14` |
| OmO 依赖判定 | `…/team-tasklist/dependencies.ts:3-8` |
| OmO 认领（锁内重查） | `…/team-tasklist/claim.ts:45-96` |
| OmO 状态机单向 | `…/team-tasklist/update.ts:9-27` |
| OmO 锁/原子写 | `…/team-state-store/locks.ts:107-209` |
| OmO 运行时状态 + 迁移 | `…/team-state-store/store.ts:15-201`、`types.ts:175-187` |
| OmO 恢复 | `…/team-state-store/resume.ts:16-86` |
| OmO 成员资格表 | `…/types.ts:189-236` |
| OmO 并发 | `…/features/background-agent/concurrency.ts:25-109` |
| OmO 深度上限 | `…/features/background-agent/subagent-spawn-limits.ts:4-81` |
| OmO 完成通知 | `…/features/background-agent/background-task-notification-template.ts:101-125` |
| OmO 团队状态（UI 信息结构） | `…/features/team-mode/team-runtime/status.ts:12-43` |
| OmO tmux attach | `…/team-core/src/team-layout-tmux/layout.ts:48-56` |
| Hermes 任务状态/block kind | `design-blend-heart/hermes/source/hermes_cli/kanban_db.py:102-134` |
| Hermes 认领 TTL / 心跳上限 | 同上 `:172`、`:182` |
| Hermes 依赖门（promote / claim 兜底） | 同上 `:3812-3896`、`:3919-3943` |
| Hermes 租约回收 | 同上 `:4131-4274` |
| Hermes 熔断 | 同上 `:6394`、`:7441-7530` |
| Hermes 工人上下文块 | 同上 `:8850-9095`（cap 常量 `:284-288`） |
| Hermes 委派契约 | `…/tools/delegate_tool.py:2425-2531`、`:661-735`、`:766-804` |
| Hermes 摘要预算/溢出 | 同上 `:1615-1744` |
| Hermes 异步完成持久化 | `…/tools/async_delegation.py:88-129`、`:271-396…` |
| Hermes 审批单核 | `…/tools/approval.py:2644-2860` |
| Hermes 写审批 stage | `…/tools/write_approval.py:230-312` |
| Hermes 澄清 | `…/tools/clarify_tool.py:20`、`:125-175` |
| Hermes cron at-most-once | `…/cron/scheduler.py:4028-4077`、`:4082-4142` |
| Hermes 执行账本 | `…/cron/executions.py:1-181` |
| BH 现状 | `design-blend-heart/CURRENT.md:42-60`、`blend-heart/control/continuation/continuation.yaml` |
