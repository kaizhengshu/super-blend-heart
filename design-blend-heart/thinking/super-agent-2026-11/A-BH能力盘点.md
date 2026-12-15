# A · blend-heart（BH）能力盘点：任务 / 跑批 / Pack / Skill / Agent / 审批

> **性质：只读调研底稿。** 本次未修改任何代码或配置；所有结论以当前仓库代码为准，文档只作交叉验证。
> **基线：** `D:\super-blend-heart`，调研时间 2026-11-22。核心实现集中在 `blend-heart/.opencode/lib/`、`blend-heart/tools/bh-batch-runner/`、`blend-heart/tools/bh-console-api/`、`blend-heart/control/batch/`。
> **口径：** 「Job」= 用户口中的任务/定时任务；「Run」= 一次执行实例；「Topic」= 题目录（`task-topic.md` + `topic-progress.md` + Pack 产物）；「可执行消息」= 控制台通知池里带 prompt 的消息。
> **标注约定：** 未在代码中找到写入者、或文档与代码冲突的，标 **「待确认」**，不当作事实。

---

## 1. 一页结论

### 1.1 关键结论（10 条）

1. **BH 是「单 Job → 多次 Run」的定时/手动触发模型，不是工作流模型。** Job 是配置（`control/batch/jobs.yaml`），Run 是一次执行记录（`control/batch/runs/`），Topic 是产物与上下文容器（`design-docs/<pack>/<task_id>/`）。三者之间只有 `jobId` / `topicId` 外键，没有父子、依赖、编排节点等结构。
2. **一次 run 只装一个 Pack、只绑一个 agent、只带一个题（可选）。** `workflow` 任务必须有 `packId` 且与题目录契约的 `pack_id` 一致；`prompt` 任务不用 Pack，用 `agentId`（默认 `build`）+ `skillPaths`；`script` 任务不碰 OpenCode。见 `blend-heart/.opencode/lib/bh-batch-jobs-lib.js:305-393`、`blend-heart/tools/bh-batch-runner/index.mjs:204-215`。
3. **执行链是「控制台进程内 tick → 闸门 → 建 run → runner 经 OpenCode HTTP 建会话 + 发 prompt → 轮询 → 收尾 → 投递」。** Runner 不用 Node SDK，走 HTTP（`blend-heart/control/batch/README.md:67`）。调度只允许 `bh-console-api` 一个进程跑 tick（`blend-heart/control/batch/README.md:47-49`）。
4. **并发是「文件状态 + 四道闸门」：全局 2、单 Job `maxConcurrent`、单题 1 个 running、同托管 OpenCode 不能同时跑不同 Pack。** 实现在 `bh-batch-scheduler-lib.js:169-229`；全局值在 `control/batch/scheduler.yaml:6`。
5. **「完成」是模型自报的软判定。** 默认 L1：空闲 `idleConfirmMs` 后发完成问询，要求回 `batch_completion` JSON；`completed=true` 即 `success`，最多问 `maxAsks` 次。开了融融监看则由 L2 验收替代 L1。见 `opencode.mjs:1264-1303`、`opencode-completion-lib.mjs:5-19`。
6. **「卡住 / 失败」有确定性兜底：** 在途无进展 `stuckInFlightMs` → `incomplete/stalled_in_flight`；全程零输出 `upstreamSilentMs` → 换新会话重试一次；`timeoutMs` / `pollMaxMs` / `hardMaxMs` 三级超时；心跳过期 → `orphan_failed`。见 §4。
7. **没有任何「任务 A 完成后自动触发任务 B」的能力。** 最接近的三处是：① 通知被**人工接受**后生成一次性 prompt 任务（`bh-console-api/index.mjs:809-822`）；② `completionCheck.closeJobOnSuccess` 只关自己；③ webhook delivery 只能把结果发给外部。全仓 grep 无 `dependsOn` / `parentRunId` / `childRuns`。
8. **HITL 集中在「决策前」和「执行后」，没有通用的「跑到一半暂停等人」机制。** 执行中只有两种停：融融判 `needs_user`（停住，且**没有恢复接口**），或 Agent 弹 `question`（直接 `question_blocked` 快速失败，不等人）。见 §6。
9. **控制台可观测面是「列表 + 详情 + 日志流」，没有 DAG / 时间线图。** 执行详情 = 描述表 + `run.log`（SSE 增量）+ 融融报告 + 对话 + 投递内容 + 实时 Agent 回复弹窗（`bh-web/src/views/BatchRunDetail.vue:388-469`）。
10. **扩展「父任务 → 子任务 DAG」的主要阻力不在 UI，而在数据模型与运行时约束：** 无依赖字段、单题唯一占用、同 Pack 串行、同 session 不能并发 prompt、单调度进程、完成判定不可聚合。见 §8。

### 1.2 先标出三处「文档 ≠ 代码」

| # | 文档说法 | 代码事实 | 判断 |
|---|----------|----------|------|
| 1 | `design-blend-heart/CURRENT.md:58`、`:187` 称「用户任务真源已移到 `~\.config\blend-heart\control\batch\jobs.yaml`，系统运维类留在 `control/batch/jobs.yaml`」，`jobs-store-split` 已落地 | `bh-batch-jobs-lib.js:13` 只定义 `control/batch/jobs.yaml`，`:274-299` 只读写这一个文件；全仓无 `isSystemOpsJob` / `migrateJobStores` / 用户 jobs 路径 | **待确认（文档冲突）**。根 `AGENTS.md:23-24` 明确说该拆分「已由公司分支实现，本仓已回退并放弃」。以代码为准：**本仓单文件** |
| 2 | UI 与验收脚本大量识别 `pending_supervisor` / `queued` / `failed` | 当前生产代码**没有写入者**：`pending_supervisor` 只在测试里构造（`test-companion-agent.mjs:245`）；`queued` 只在测试；`failed` 只在旧测试；`agentTick` 仍在轮询 `pending_supervisor`/`needs_user`（`bh-agent-lib.js:1256-1267`） | **遗留状态（待确认是否保留兼容）** |
| 3 | 任务字段里有 `model`，UI 有「模型」概念 | `job.model` 只被写进 run 记录（`bh-batch-scheduler-lib.js:293`），`runOpencodeAgent` 调 `postUserMessage` 时不传 model；全仓无 `job.model` 消费点 | **仅记录，不生效（待确认是否有意）** |

---

## 2. 任务模型字段表

### 2.1 三个对象与真源文件

| 对象 | 真源 | 角色 | 证据 |
|------|------|------|------|
| **Job（定时任务实例）** | `blend-heart/control/batch/jobs.yaml`（`jobs_version` + `jobs[]`） | 可执行配置：何时跑、跑什么、怎么跑、跑完怎么交付 | `bh-batch-jobs-lib.js:13`、`:274-299`、`:134-171` |
| **Template（任务模板）** | 底座：`control/batch/platform-templates.yaml`；用户：`control/batch/templates.yaml` | 创建 Job 的母版；管理属性独立（scope/distribution/reviewStatus/lineage） | `bh-batch-templates-lib.js:8-9`、`:26-48` |
| **Run（执行实例）** | `control/batch/runs/<runId>.json` + 索引 `control/batch/runs-index.json` | 一次执行的快照与结果；控制台列表/详情都读它 | `bh-batch-runs-lib.js:10-11`、`:114-141`、`:284-307` |
| 全局调度参数 | `control/batch/scheduler.yaml` | tick 间隔、全局并发、心跳阈值 | `bh-batch-scheduler-lib.js:40-57` |
| 全局 Runner 参数 | `control/batch/runner.yaml` | OpenCode 地址、轮询/超时/空闲阈值、webhook 重试 | `bh-batch-runner-config-lib.js:21-61` |
| 立即跑队列 | `control/batch/trigger-queue/*.json` | 手动触发入队，scheduler 消费 | `bh-batch-trigger-lib.js:21-39` |
| 投递结果 | `control/batch/deliveries/<jobId>/latest.txt` + `<runId>.txt` | 文件型交付 | `bh-batch-delivery-lib.js:39-80` |
| 融融监看产物 | `bh-agent/reports/<runId>.md`、`bh-agent/dialogues/<runId>.md` | L2 验收结论与对话证据 | `bh-agent-lib.js:36-68` |

**Job / Template / Run 的关系：**

```text
Template --(创建/复制/升级)--> Job --(每次触发)--> Run --(可选)--> Topic
   |                              |                    |
   | 管理字段：scope/             | 执行字段            | topicId 外键
   | distribution/reviewStatus    | jobId 外键          | 产物+进度账本
   | sourceTemplateId/lineageId   | 不存 prompt 副本     |（workflow 才有）
```

- Template → Job 会重新分配 `id`（`from-<tplId>`）、补默认 `schedule`（`0 4 * * *`），且不复制 `delivery`；管理字段按 scope 补齐（`bh-batch-templates-lib.js:112-158`）。
- Run 只存 `jobId`、`jobName` 快照、`type`、`packId`、`sourceTemplateId`、`sourceMessageId`（`bh-batch-runs-lib.js:123-135`、`:286-305`）；**不存 prompt/字段快照**。详情页的投递内容会回读当前 Job（`bh-console-api/index.mjs:2480-2487`），因此 Job 被删/改后，历史 run 的可解释性依赖 run 自身字段。
- 一个 Job 可以有多个 Run（受 `maxConcurrent` 与全局并发限制）；一个 Run 只属于一个 Job、最多一个 Topic。

### 2.2 Job 字段逐项说明

> 字段全集来自序列化白名单（`bh-batch-jobs-lib.js:136-171`）＋嵌套块（`:182-256`）＋校验器（`:305-410`）。

#### A. 身份与分类

| 字段 | 类型/取值 | 含义 | 证据 | 备注 |
|------|-----------|------|------|------|
| `id` | kebab-case，`^[a-z][a-z0-9-]*$` | Job 唯一 ID；新建由 `allocateJobId` 生成 `job-xxxxxx` | `:54-61`、`:310-313` | 删除后 run 仍保留 `jobId` |
| `name` | string | 显示名；会写进 run 的 `jobName` | `:314-316`、`:288` | |
| `enabled` | bool，默认 true | 是否参与 cron/手动触发；false 时手动触发返回 409 | `:574`、`console-api:2728-2730` | 由 `patchJob` 写审计 |
| `kind` | `prompt` / `workflow` / `script` | 任务类型，决定走哪条执行/装配分支 | `:317-328`、`scheduler:231-272` | 旧 `kind=prompt + exec=script` 自动迁移为 `script`（`:77-81`） |
| `type` | 工作类型树 ID，默认 `other` | 业务分类。**代码里没有 `workType` 字段**，只有 `type` | `:83`；树在 `registry/work-types.yaml:3-31` | 用于列表筛选、系统维护判定、日报归因 |
| `exec` | `agent` / `script` | 执行器类型；`script` 由 `kind=script` 强制 | `:321-327`、`normalizeJobRecord:99-111` | prompt/workflow 只能 agent（J04b/J04d） |
| `agentId` | string | **prompt 任务**的主 Agent（默认 `build`）；workflow 会被删除（agent 跟 Pack） | `:208-211`、`:391` | UI 可从 `/batch/agents` 选（排除 subagent） |
| `packId` | string | **workflow 任务**的 Pack；必须与题目录契约一致 | `:370-372`、`:379-390`；`bh-batch-topic-lib.js:193-209` | prompt/script 会删掉该字段 |
| `topicId` | string | 绑定的题目录/任务 ID；workflow 必填（cron 尤其） | `:90-98`、`:341-343`、`scheduler:233-245` | prompt/script 会删掉 |
| `continue` | bool | workflow 续跑语义：`true` 表示长期绑定一个题反复跑；影响「一题只能被一个续跑 Job 占用」与成功后是否自动关任务 | `:376-378`、`:418-444`、`:602-622` | prompt 强制 false；script 删除 |
| `systemIds` | string[] | 建题时写入 `task-topic.md.system_ids` 的业务系统 ID；运行时不直接参与装配 | `:212-217`；`upsertJob:523-552` | 只在自动开题时用 |
| `skillPaths` | string[] | 追加技能目录（相对 `blend-heart/` 或绝对路径）；会合并进本次 LoadResult | `:46-49`、`:101`、`:392`；`bh-load-result-lib.js:144-172` | 路径不存在报 J14 |

#### B. 调度与并发

| 字段 | 类型/取值 | 含义 | 证据 | 备注 |
|------|-----------|------|------|------|
| `schedule` | 5/6 段 cron（`Asia/Shanghai`） | 定时规则；必填且校验 | `:331-340`；`bh-cron-lib.js` | tick 每分钟，按「同一分钟只触发一次」去重 |
| `runAt` | ISO 时间 | 最早可执行时间；未到则跳过 cron；**手动触发不检查它**（`attemptStartRun` 无此判定） | `scheduler:397`、`:478` | **起跑后不清空**；一次性任务靠它控「接受后 10 分钟」 |
| `runOnce` | bool | 一次性任务；`completedAt` 已存在则跳过；cron 起跑后立即置 `enabled=false` + `completedAt` | `scheduler:396`、`:477`、`:489-491` | 注意是「起跑即完成标记」，与成功与否无关；trigger 路径不会自动关 |
| `maxConcurrent` | int ≥1，默认 1 | 同一 Job 允许同时存在的活跃 run 数（running + pending_supervisor + needs_user） | `:578`；`runs-lib:219-237` | 仍受全局 2 限制 |
| `timeoutMs` | ms / null | run 级超时：runner 用作硬上限，scheduler 也会回收 | `:579`；`runs-lib:418-439`；`opencode.mjs:739-746` | runner 取 `min(job.timeoutMs, pollMax)` |
| `maxRetries` | int，默认 3 | 失败后自动重试次数预算（attempt 从 1 起） | `:577`；`scheduler:299-368` | 只对 `error/failed/timeout/orphan_failed/opencode_disconnected/supervisor_rejected/supervisor_exhausted` 生效；退避 `retryBaseDelayMs * attempt`（默认 60s） |

#### C. 会话与模型

| 字段 | 类型/取值 | 含义 | 证据 | 备注 |
|------|-----------|------|------|------|
| `sessionMode` | `new` / `bind`，默认 `new` | `new` 每次 Run 新建 OpenCode 会话；`bind` 复用 `sessionId` | `opencode.mjs:802-806`；`runner/index.mjs:346` | 模板可校验；Job 侧没有显式校验 |
| `sessionId` | string | `bind` 模式绑定的 OpenCode 会话；会话失效自动补建后**回写 Job** | `opencode.mjs:802-806`；`runner/index.mjs:381-400` | 会话标题 = `runId`（`opencode.mjs:793-794`、`:142-167`） |
| `model` | string / null | 只写入 run 记录，**未传给 OpenCode** | `scheduler:293`；grep 无消费点 | 待确认是否有意留空 |

#### D. 完成、监看与交付

| 字段 | 类型/取值 | 含义 | 证据 | 备注 |
|------|-----------|------|------|------|
| `completionCheck` | 对象 | 完成判定参数 | `:228-237`；`opencode.mjs:747-753` | |
| `completionCheck.maxAsks` | int，默认 3 | 最多追问几次 `batch_completion` | `opencode.mjs:750`、`:1441-1445` | 用尽 → `incomplete/max_asks_exhausted` |
| `completionCheck.idleConfirmMs` | ms，默认 90s（本仓 `runner.yaml` 覆盖为 10s） | 会话空闲多久后发第一次完成问询 | `opencode.mjs:747-749`；`control/batch/runner.yaml:12` | 每次追问后重新等 |
| `completionCheck.closeJobOnSuccess` | bool | 成功后关闭 Job（`enabled=false` + `completedAt` + `completionRunId`） | `:602-622`；`runner/index.mjs:499-505` | 未显式 false 时，workflow 且 `continue=false` 默认关 |
| `completionCheck.userPrompt` | string | 覆盖默认完成问询的用户段 | `opencode.mjs:751-753`；`completion-lib:36-48` | |
| `supervisor` | 对象 | 融融监看（L2/对话验收） | `:218-227`；`bh-agent-lib.js:392-611` | |
| `supervisor.enabled` | bool | 开启后 Runner 不发 L1 完成问询，改交融融 | `opencode.mjs:1323-1440` | |
| `supervisor.function` | string | `companion.yaml` 中的功能 ID，默认 `batch_supervisor` | `bh-agent-lib.js:396-400` | |
| `supervisor.maxRounds` | int，默认 5 | 监看轮次上限（也读 `maxClarifications`） | `bh-companion-config-lib.js:41-46` | |
| `supervisor.forceComplete` | bool | 「必须完成、不转待用户」：needs_user 降级为 confirm；环境缺工具时确定性放行 | `bh-agent-lib.js:427-448`、`:549-568` | **L1 完成问询没有接 forceComplete**（`opencode.mjs:751-753` 未传参） |
| `delivery` | 对象 | 执行结果投递 | `:238-256`；`bh-batch-delivery-lib.js:134-161` | 缺省自动补 file 型（`:404-409`） |
| `delivery.type` | `file` / `webhook` / `both` / `none` | 投递方式 | `delivery-lib:134-153` | |
| `delivery.file.path` | 相对路径 | `latest.txt` 路径；同目录再写一份 `<runId>.txt` | `delivery-lib:44-77` | |
| `delivery.webhook.url/headers` | string / map | POST JSON；最多重试 `webhook.maxRetries` | `delivery-lib:88-127` | |
| `notification` | `{mode, provider}` | 遗留的「通知拉取」标记；当前主要用作**底座归属判定** | `normalizeJobRecord:84-86` | 仅持久化与分类，不驱动运行 |
| `successNotification` | `{enabled,title,content}` | 成功后写通知池；标题≤20、内容≤100 | `bh-batch-notification-lib.js:3-41` | 只对 `status=success`；脚本输出 `{ok:false}` 会跳过 |

#### E. 来源与管理范围

| 字段 | 类型/取值 | 含义 | 证据 | 备注 |
|------|-----------|------|------|------|
| `sourceTemplateId` | string | 来源模板 ID；也用于识别旧底座任务 | `bh-batch-jobs-lib.js:84-86`、`:658-665`；`bh-batch-scheduler-lib.js:151` | |
| `sourceMessageId` | string | 由哪条可执行通知创建 | `bh-batch-scheduler-lib.js:152`；`console-api:813-818` | 消息中心可跳回任务 |
| `scope` | `user` / `base` | 管理归属；默认 user，旧底座通知任务推 base | `:16`、`:86` | |
| `managedBy` | `user` / `base` | 维护方；默认跟随 scope | `:17`、`:87` | |
| `visibility` | `normal` / `maintenance` | 可见性；base 默认 maintenance | `:18`、`:88` | |
| `baseProtection` | bool | 派生：`scope=base` 即 true | `:89` | 前端/守卫用 |
| `disableAudit` | `{at,reason,action}` | 底座任务停用/恢复/删除审计（最近一次内嵌；另写 `maintenance-audit.json`） | `:641-653`、`:739-756` | 只保留 `disableAudit` 跨升级 |
| `completedAt` / `completionRunId` | ISO / runId | 一次性任务完成标记与最后一次成功 run | `:158-160`、`:615-620` | UI 显示「已完成」 |

### 2.3 Template 字段（与 Job 的差异）

模板可用字段与 Job 基本同构（`bh-batch-templates-lib.js:188-253`），但有**硬差异**：

- **禁止** `topicId` / `delivery` / `enabled`（`validateCustomTemplate:380-385`）——题在创建 Job 时选，投递由 Job 生成时补。
- 模板独有管理链：`scope=user|base`、`distribution=local|git`、`reviewStatus=none|pending|rejected|published`、`sourceTemplateId`、`lineageId`、`visibility`、`promotedFromId/promotedToId/promotionStatus/promotedAt`、`copiedFromVersion`、`review`/`reviewHistory`（`:26-48`、`:308-341`、`:482-556`）。
- `kind=prompt` 必须有 `agentId`；`kind=workflow` 必须有 `packId`；`kind=script` 必须有 `scriptPath`（`:361-376`）。
- 用户模板「升级为底座模板」→ 生成 `reviewStatus=pending` 候选；底座模板「审核通过/驳回」只写状态与意见，**不执行 Git**（`:470-506`、`:534-557`）。

### 2.4 Run 字段与目录结构

`createRunRecord` 写入的字段（`bh-batch-runs-lib.js:284-307`）：

| 字段 | 含义 |
|------|------|
| `id` | `run-YYYYMMDD-HHmmss-<6hex>`（`:266-278`） |
| `jobId` / `jobName` | 所属 Job 与名称快照 |
| `topicId` | 本次运行的题（可空；manual trigger 可覆盖多个题） |
| `status` | 生命周期状态（见 §4） |
| `trigger` | `cron` / `manual` / `retry`（`scheduler:146-153`、`:361`） |
| `startedAt` / `finishedAt` | 起止时间 |
| `attempt` | 第几次尝试（重试 +1） |
| `lastHeartbeatAt` | 心跳，供 orphan 回收 |
| `timeoutMs` / `model` / `packId` / `kind` / `type` | 执行快照 |
| `sourceTemplateId` / `sourceMessageId` | 来源链 |
| `sessionId` | 本次 OpenCode 会话（runner 尽早回写，`runner:366-367`） |
| `message` / `error` / `loadErrors` | 跳过原因 / 错误 / 装载错误 |
| `outputText` | 最终输出（模型文本或脚本 stdout+stderr） |
| `deliveryPath` / `deliveryError` | 投递结果 |
| `notificationId` / `notificationError` | 成功通知结果 |
| `logPath` | `control/batch/runs/<runId>/run.log` |
| `diagnostics` | 耗时、消息数、在途工具、noProgressMs、abort 结果（`opencode.mjs:952-973`） |
| `supervisorVerified` / `supervisorRound` | L2 验收结果与轮次 |
| `cancelRequested` / `cancelRequestedAt` | 取消请求（先标记，runner 收到后 abort） |
| `retried` | 该失败 run 已被重试（防止重复重试） |

目录结构：

```text
control/batch/
  jobs.yaml                  # Job 真源
  platform-templates.yaml    # 底座模板
  templates.yaml             # 用户模板
  scheduler.yaml             # tick / 全局并发 / 心跳
  runner.yaml                # OpenCode / 轮询 / webhook
  runs/<runId>.json          # Run 全量
  runs/<runId>/run.log       # 结构化日志（SSE 详情页读取）
  runs-index.json            # 列表索引，最多 500 条（runs-lib:139）
  trigger-queue/<jobId>-<ts>-<hex>.json
  deliveries/<jobId>/latest.txt + <runId>.txt
  maintenance-audit.json     # 底座维护任务停用/删除审计
  ../archives/batch/<category>/<YYYY>/<MM>/<runId>/  # 归档后
bh-agent/
  reports/<runId>.md
  dialogues/<runId>.md
```

### 2.5 用户任务 vs 系统运维任务如何分流

**代码事实（本仓）：**

1. **数据侧不拆文件**：`bh-batch-jobs-lib.js:13`、`:274-299` 只有一个 `control/batch/jobs.yaml`。
2. **归属判定**：`normalizeJobRecord` 按 `scope`/`managedBy`/`visibility` 归一（`:84-89`）；`isBaseMaintenanceJob` 判定顺序为显式 `scope/base` → 显式 `user` 直接 false → 兼容 `sourceTemplateId === bh-pull-base-notifications`（`:658-665`）。
3. **列表分流**：`GET /api/v1/batch/jobs` 默认排除 `isBaseMaintenanceJob`；`scope=base` 或 `includeBase=true` 才返回（`console-api:2305-2310`）。
4. **写保护**：底座任务停用/删除/批量删除必须 `confirmBaseImpact=true` + 非空 `reason`（`:730-737`）；用户侧 `type=system-maintenance` 任务另需 `confirmSystemMaintenance`，且禁止批量删除（`:686-723`）；确认后写 `disableAudit` 与 `maintenance-audit.json`。
5. **执行历史分流不同口径**：`GET /batch/runs?view=ordinary|maintenance` 按 `job.type === "system-maintenance"` 分（`console-api:2379-2385`），**不是**按 scope。当前 `jobs.yaml` 里三个系统维护任务都是 `scope=user`（`jobs.yaml:20-23` 等），所以它们：在「我的任务」里默认可见，但在执行历史的 maintenance 视图里被归为维护类。**这是现状，不一定是设计意图。**
6. **模板分流**：底座模板 `scope=base` + `distribution=git` + 默认 `reviewStatus=published`；用户模板 `scope=user` + `local` + `none`（`templates-lib:35-44`）。

**文档冲突**：`CURRENT.md:58/187` 描述的用户任务真源拆分在本仓代码中不存在；根 `AGENTS.md:23-24` 明确说本仓已回退。后续设计**不要假设本仓有双文件/双 store**（见 §1.2）。

---

## 3. 执行链路时序（文字版）

### 3.1 从 cron 到 Agent 跑完

```text
[启动]
 bh-console-api 启动
   ├─ ensureManagedOpencode()                     console-api:2807-2823
   └─ 后台 tick：setTimeout(3s) + setInterval(tickIntervalMs)   console-api:2840-2853
        （tickIntervalMs 默认 60000，scheduler.yaml:5）

[每个 tick] schedulerTick(root, {executeRunner})   scheduler-lib:376-510
 1. 回收：recycleTimedOutRuns → timeout
          applyPendingCancellations → cancelled
          recycleOrphanRuns(heartbeatStaleMs) → orphan_failed     :383-385
 2. 读全部 Job（listJobs）并建 Map                                  :387-388
 3. detectDueWork：trigger 队列 / cron 到点 / 重试候选               :391-402
 4. OpenCode 闸门 checkBatchRunnerGate                              :404
      ├─ 无到点工作 → 直接返回（不自动开链接）                      :407-410
      ├─ 有活但未连 → openOpencodeForRun（等价「开启链接」）        :412-419
      └─ 自动开失败 → opencodeBlocked，本轮不跑                     :420-432
 5. 消费 trigger-queue（按文件名字典序；每个可含多个 topicIds）     :435-473
 6. cron 到点（schedule 匹配 + 同分钟未触发 + runAt 已到）          :475-499
 7. 失败重试（退避 + maxRetries + 无 running）                      :501-507
 8. 每个起跑：await executeRunner(run, job, loadResult)             :464-470/492-498/502-506
      in console-api 里 executeRunner 是 fire-and-forget（不等跑完） console-api:300-310
      in bh-scheduler CLI 里是 await（串行）                         bh-scheduler/index.mjs:29-31
```

**闸门顺序（决定一次触发是否真的起跑）**，`attemptStartRun`（`scheduler-lib:163-297`）：

1. `enabled === false` → `disabled`（不建 run）。
2. 同 Job 活跃 run ≥ `maxConcurrent` → manual 记 `skipped_overlap`；cron 直接放弃（**不记 run**）。
3. 同 Topic 已有 running → manual 记 `skipped_topic_busy`；cron 放弃（不记 run）。
4. 全局 running agent run ≥ `globalMaxRunning(2)`：
   - `onGlobalBusy=queue`（默认）→ `global_busy_queue`，trigger 留在队列里下轮再试；
   - `skip` → manual 记 `skipped_global_busy`；cron 放弃。
5. 本次 `packId` 与正在跑的其他 Pack 不同 → `skipped_pack_busy`（cron 放弃）。
6. `kind=workflow` 且 cron 未绑 `topicId` → `no_match`（记 run）。
7. workflow 题不存在 → `error`（记 run，`topic_not_found`）。
8. 解析 LoadResult 失败 → `error`（记 run，`loadErrors`）。
9. 全部通过 → `createRunRecord(status=running)`，返回 run + LoadResult。

**一次 run 的执行（runner）**：

```text
executeRun(root, runId, job, loadResult)                 runner/index.mjs:61-508
 ├─ 写日志目录、touchHeartbeat、题目录快照                 :101-107
 ├─ 非 stub 先 probe OpenCode；不可达 → skipped_opencode    :109-123
 ├─ 取消检查 → cancelled                                   :125-128
 ├─ 读 run.topicId（run 优先于 job）                        :130-131
 ├─ kind=script：spawn(node scriptPath)，stdout+stderr 聚合  :139-174
 │    exit 0 → success；否则 error；取消 → cancelled
 └─ kind=prompt/workflow：
      ├─ 若未传 loadResult → resolveBatchLoadResult          :188-195
      ├─ workflow：展开题占位符 + 追加【跑批题目上下文】      bh-batch-topic-lib.js:149-185
      ├─ agent 选择：
      │    workflow → lr.coreSlot.agent（Pack 的 agent）      runner:208-211
      │    prompt   → job.agentId || build                    :208-211
      ├─ writeRuntimeLoad(runId) + reloadOpencodeConfig       :332-336
      │    （instance/dispose + GET /config，让 skills.paths 生效）
      ├─ runOpencodeAgent(...)                                :341-369
      │    ├─ 会话：bind 用 job.sessionId，否则 createSession(title=runId)
      │    │                                        opencode.mjs:802-806
      │    ├─ bootstrapRoutedSession(sessionId, {agent,pack,topic,skillPaths})
      │    │    → .opencode/bh-welcome-session.json            :810-817
      │    ├─ switchSessionAgent(sessionId, agentId)（失败忽略）:820-823
      │    ├─ 组装 prompt：角色/任务/执行要求/本机工具环境
      │    │    + system 字段：execution-standards + 运行纪律 + 题输出约束
      │    │                                        :754-773、:502-510
      │    ├─ postUserMessage：prompt_async → /message → /api prompt
      │    │    失败按「会话缺失」自愈：新建会话重发一次        :265-388
      │    ├─ 轮询循环（pollIntervalMs=2s）                     :986-1510
      │    │    活动签名变 → 重置 idle / 无进展预算
      │    │    权限拒绝 → 注入一次替代方式；再次拒绝 → incomplete
      │    │    inFlight 且 no-progress ≥ stuckInFlightMs → incomplete/stalled_in_flight
      │    │    全程零输出 ≥ upstreamSilentMs → 新会话重发（限 1 次）
      │    │    401 模型认证 → 重启托管 opencode + 等登录 + 重发
      │    │    挂起 question → question_blocked（快速失败）
      │    │    软截止到点但仍有 activity → 按 activeGraceMs 延长，≤ hardMaxMs
      │    │    空闲 idleConfirmMs → 发完成问询（或交融融）
      │    │    解析 batch_completion；completed=true → success
      │    └─ 收尾：非 success/needs_user 且 abort；写 diagnostics
      └─ 回到 executeRun：token 对账（异步，不阻塞）            :436-456
           ├─ successNotification 写通知池                     :458-465
           ├─ delivery（file/webhook）                         :467-477
           ├─ patchRun 最终状态/输出/会话/日志                  :479-495
           ├─ recordEvent（观测）                              :497
           └─ success 时 maybeCloseJobOnSuccess                :499-505
```

### 3.2 并发到底怎么处理

| 维度 | 机制 | 证据 | 实际效果 |
|------|------|------|----------|
| 调度进程 | 只允许 `bh-console-api` 跑 tick | `control/batch/README.md:47-49` | 第二进程会落到陈旧 URL → `prompt_not_in_session` |
| 全局 | `globalMaxRunning: 2`，按「running 且 kind≠script」计 | `scheduler.yaml:6`；`runs-lib:192-198` | 最多 2 个 Agent run 同时跑；脚本 run 不占额度 |
| 单 Job | `maxConcurrent`（默认 1），统计 running + pending_supervisor + needs_user | `scheduler:169-181`；`runs-lib:219-237` | 支持一个 Job 多 run（若调大），但会撞全局/题的闸门 |
| 单题 | 同 `topicId` 只允许 1 个 running | `scheduler:184-196`；`runs-lib:243-251` | 两 Job 操同一题会互斥 |
| 单 Pack | 同托管 OpenCode 不允许不同 `packId` 并发（skills 是全局 config） | `runs-lib:205-213`；`scheduler:215-229` | 不同 Pack 的子任务不能并行 |
| 单会话 | 同一 OpenCode session 不能并发 prompt（busy 会超时/aborted） | `control/batch/README.md:94` | bind 会话尤其要注意；`maxConcurrent>1` 时建议 `sessionMode:new` |
| tick 内顺序 | trigger 逐文件、逐 topic 串行尝试；cron 逐 Job 串行尝试 | `scheduler:435-499` | 起跑是串行的；**跑起来之后**在 console-api 内并行 |
| 全局忙 | 默认 `queue`：trigger 不消费，留到下轮 | `scheduler:198-213`、`:456-459` | cron 不排队，下一分钟重新判定 |

**结论：** 现有模型支持「同一时刻最多 2 个互不冲突的 Agent run」，冲突维度是 Job / Topic / Pack / 全局 / 会话。**没有「同一个 run 内并行子任务」的调度概念**；run 内的并行只能靠 OpenCode 的 `task` 工具派 subagent（见 §5.4）。

### 3.3 Runner 怎么判断「完成 / 卡住 / 失败」

| 判定 | 触发条件 | 结果 | 证据 |
|------|----------|------|------|
| 正常完成 | 完成问询后回复 `batch_completion.completed === true`，且不是开场白文本 | `success` + `completionVerified` | `opencode.mjs:1264-1303`、`completion-lib:279-281` |
| 融融验收完成 | `supervisor.enabled` 且融融 `verified` | `success` + `supervisorVerified` | `opencode.mjs:1416-1421`；`bh-agent-lib.js:1217-1230` |
| 在途卡死 | `inFlight` 且活动签名 ≥ `stuckInFlightMs`（默认 300s）无变化 | `incomplete` / `stalled_in_flight`，并 abort | `opencode.mjs:1067-1072` |
| 空闲无文字 | 无在途工具、无已完成工具活动，超过 `silentIdleFloorMs` 或 `max(idleConfirmMs*8,180s)` | `incomplete`（`empty_idle`/`upstream_silent`/`upstream_auth_failed`） | `opencode.mjs:1319-1347`、`:1447-1479` |
| 完成问询用尽 | `askCount >= maxAsks` | `incomplete` / `max_asks_exhausted` | `opencode.mjs:1441-1445` |
| 权限拒绝 | 同 session 第一次注入替代提示；出现**新指纹**或第二次拒绝 | `incomplete` / `permission_denied_*` | `opencode.mjs:1010-1064` |
| 弹 question | 检测到挂起 question | `question_blocked`（不代答） | `opencode.mjs:1139-1158` |
| 上游静默 | 首 prompt 后全程零输出 ≥ `upstreamSilentMs`（默认 45s），且未重试过 | 换新会话重发一次；再失败 → `upstream_silent` | `opencode.mjs:1214-1263` |
| 软截止超时 | `deadline` 到，且无 activity | `error`「等待超时」 | `opencode.mjs:1530-1546` |
| 硬上限 | `hardMaxMs`（默认 2h） | 同上 | `opencode.mjs:718-746`、`:882` |
| 会话停摆 | 只在 supervisor 模式：工具已返回但无终稿，`stallRecoverMs` 后注入续跑提示（最多 2 次），仍无文字 → `stalled_no_text` | `incomplete` | `opencode.mjs:1323-1392` |
| 执行异常 | 抛错（含 postPrompt 失败、OpenCode 不可达） | `error` | `opencode.mjs:840-851`、`runner:404-412` |
| 心跳过期 | scheduler 看到 running 但 `lastHeartbeatAt` 超 `heartbeatStaleMs` | `orphan_failed` | `runs-lib:396-412` |
| 超时回收 | scheduler 看到 running 且 `startedAt` 超 `run.timeoutMs ?? job.timeoutMs` | `timeout` | `runs-lib:418-439` |

**关键点：** `completionCheck` 只影响「什么时候问」；`forceComplete` 的固定段只在融融监看路径生效（`bh-agent-lib.js:577-584`），L1 不注入。`idleConfirmMs` 本仓 `runner.yaml` 设为 **10s**（比默认 90s 激进），意味着「安静 10 秒」就可能被问是否完成。

### 3.4 OpenCode 会话：创建 / 复用 / 与题的绑定

| 主题 | 事实 | 证据 |
|------|------|------|
| 创建 | `POST /session`（优先）或 `/api/session`；标题 = `runId`；建会话后若标题未采纳会 `PATCH /session/:id` 补改名 | `opencode.mjs:142-185`、`:793-794` |
| `sessionMode:new` | 每次 run 新建；上下文靠 `task-topic.md` + `topic-progress.md` 恢复（README 也建议续跑任务用 new） | `opencode.mjs:802-806`；`README.md:96-98` |
| `sessionMode:bind` | 复用 `job.sessionId`；若会话失效（404/SPA/not_found），`postUserMessage` 自动新建并重发，runner 把新 id **回写 Job** | `opencode.mjs:365-388`；`runner:381-400` |
| 会话 ↔ 题 | `bootstrapRoutedSession` 写 `.opencode/bh-welcome-session.json`：`{agent, pack, topic_rel, source:"batch", skill_paths}`；技能解析、题产物输出、会话 Pack 都从这里读 | `bh-batch-session-bootstrap-lib.js:32-79`；`bh-session-skills-lib.js:8-25`；`bh-topic-output-lib.js:11-42` |
| 会话 ↔ Pack | `resolveSessionPack`：先看 session 的 `pack`，再看 `topic_rel` 的 `task-topic.md.pack_id` | `bh-pack-mount-lib.js:500-523` |
| 子会话继承 | 技能目录与题输出上下文都会沿 `parentID` 向上找（最多 8 层） | `bh-session-skills-lib.js:14-24`；`bh-topic-output-lib.js:61-76` |
| 会话标题 | 手工开题/续跑用 `task_id`；跑批用 `runId` | `CURRENT.md:183`；`opencode.mjs:793-794` |
| 并发限制 | 同一 session 不能并发 prompt；bind 会话被残留 running 工具毒化时用 `abortSession` 清理 | `README.md:94`；`opencode.mjs:83-104` |

### 3.5 有没有「任务 A 完成 → 触发任务 B」

**没有内建能力。** 证据与最接近的三条路径：

1. **全仓无依赖/父子字段**：grep `parentRunId|parentJobId|dependsOn|depends_on|childRuns|subRuns|dagId|workflowId` 在 BH 代码中无匹配（仅 vendor 的 BMAD 文档提到 `depends_on`）。
2. **`completionCheck.closeJobOnSuccess` 只关闭当前 Job**，不创建下一任务（`bh-batch-jobs-lib.js:602-622`）。
3. **通知接受 → 创建一次性任务**：`POST /api/v1/notifications/:id/accept` 会 `upsertJob` 一个 `kind=prompt`、`schedule="* * * * *"`、`runAt=接受+10min`、`runOnce=true`、`closeJobOnSuccess=true` 的任务（`console-api:809-822`）。这是**人接受**触发，不是 A 完成触发；`execute` 只是入 trigger-queue（`:824-830`）。
4. **delivery webhook** 可以把结果 POST 给外部系统，由外部再触发 BH（外部编排），BH 内部没有回调入口语义（`delivery-lib:88-127`）。
5. **`trigger-queue`** 可以被任何进程写文件来触发一个 Job（`trigger-lib:21-39`），但没有「谁在 run 结束后写」的代码。

**结论：** 做「父任务 → 子任务 DAG」，触发边是**新增能力**，不是复用现有 scheduler。

---

## 4. 状态机

### 4.1 Run 状态表（谁写、怎么结束）

| status | 写入者/位置 | 含义 | 终态 | 备注 |
|--------|-------------|------|------|------|
| `running` | scheduler `createJobRun`（`:286-296`）；retry（`:355-363`） | 已起跑 | 否 | 起跑先落盘，再执行 |
| `success` | runner（`opencode.mjs:1512-1517`）；L2（`bh-agent-lib.js:1217-1230`） | 完成 | 是 | `completionVerified` / `supervisorVerified` 可区分 |
| `incomplete` | runner（stalled / empty_idle / maxAsks / permission） | 未完成但未崩溃 | 是 | 不自动重试（不在 RETRYABLE_FAILURES） |
| `error` | runner（`:840-851`、`:1541-1546`）；scheduler load error（`:273-283`） | 执行/装配失败 | 是 | 可重试 |
| `cancelled` | runner（`:987-989`）；scheduler 回收（`runs-lib:446-463`）；console（`:2602-2627`） | 用户取消 | 是 | 可重试？不在集合 |
| `timeout` | scheduler `recycleTimedOutRuns`（`runs-lib:418-439`） | 超过 run/job timeout | 是 | 可重试 |
| `orphan_failed` | scheduler `recycleOrphanRuns`（`:396-412`） | 心跳过期 | 是 | 可重试 |
| `question_blocked` | runner（`:1139-1158`） | Agent 弹 question | 是 | 快速失败，不等人 |
| `skipped_opencode` | runner（`:109-123`） | OpenCode 不可达 | 是 | 交付 SKIP 未包含它（小瑕疵） |
| `needs_user` | 融融监看（`bh-agent-lib.js:465-476`、`:549-568`）；runner 透传（`:1422-1430`） | 需人决策 | **事实上的终点** | `agentTick` 会跳过它（`:1264`）；无恢复接口 |
| `supervisor_exhausted` | runner（`:1431-1434`）；L2（`:1233-1246`） | 监看轮次用尽 | 是 | 可重试 |
| `supervisor_rejected` | L2（`bh-agent-lib.js:1233-1246`） | 验收驳回 | 是 | 可重试 |
| `skipped_overlap` | scheduler（`:169-181`） | 同 Job 已满 | 是 | 仅 manual 记录 |
| `skipped_topic_busy` | scheduler（`:184-196`） | 同题在跑 | 是 | 仅 manual 记录 |
| `skipped_global_busy` | scheduler（`:198-211`） | 全局满 + `onGlobalBusy=skip` | 是 | 默认 queue 不产生 |
| `skipped_pack_busy` | scheduler（`:215-229`） | 不同 Pack 在跑 | 是 | 仅 manual 记录 |
| `no_match` | scheduler（`:233-245`） | workflow cron 无题 | 是 | |
| `pending_supervisor` | **无生产写入者**（仅测试） | 「待验收」的遗留态 | — | UI/agentTick 仍兼容 |
| `queued` | **无生产写入者**（仅测试） | 遗留排队态 | — | UI 兼容 |
| `failed` | **无生产写入者**（仅旧测试） | 遗留失败态 | — | UI/重试集合兼容 |

### 4.2 状态流转示意

```text
                     ┌──────────── skipped_* / no_match（未起跑，记或不记）
                     │
trigger/cron/retry ──┴──> running ──┬──> success ──> (closeJobOnSuccess? enabled=false)
                                   ├──> incomplete
                                   ├──> error
                                   ├──> cancelled
                                   ├──> timeout          （scheduler 回收）
                                   ├──> orphan_failed    （scheduler 回收）
                                   ├──> question_blocked
                                   ├──> needs_user ──X    （无恢复）
                                   ├──> supervisor_rejected
                                   └──> supervisor_exhausted

失败类（error/failed/timeout/orphan_failed/opencode_disconnected/
        supervisor_rejected/supervisor_exhausted）
   └─ 若 job.maxRetries>0 且 attempt<=maxRetries 且无 running
        → 新 run（trigger=retry, attempt+1）；旧 run 标 retried=true
```

### 4.3 状态集散落在 5 个地方（扩展时必须同步）

1. 写入：`opencode.mjs` / `bh-batch-scheduler-lib.js` / `runs-lib` / `bh-agent-lib.js`
2. 重试白名单：`bh-batch-scheduler-lib.js:300-308`
3. 跳过白名单：`bh-batch-runs-lib.js:536-542`
4. 交付跳过白名单：`bh-batch-delivery-lib.js:9-15`
5. UI 标签/颜色：`bh-web/src/composables/useBatchTopic.js:130-168`；`BatchRunDetail.vue:63-74`

---

## 5. Pack / Skill / Agent 装配

### 5.1 `pack.yaml` 字段

本仓三个官方 Pack：`chat`、`superpowers`、`mattpocock`（`registry/packs.yaml:11-23`）。

| 字段 | 示例 | 作用 | 证据 |
|------|------|------|------|
| `format_version` | 1 | 清单版本 | `packs/superpowers/pack.yaml:1` |
| `id` | `superpowers` | Pack ID | `:2` |
| `version` | `0.1.0` | 版本 | `:3` |
| `label` | 中文说明 | 控制台显示名 | `:4` |
| `category` | `other` | 分类 | `:5` |
| `entry` | `using-superpowers` / `bh-chat` / `ask-matt` | 入口技能或 Agent 名 | `:6` |
| `entry_type` | `skill` / `agent` | 入口类型 | `:7` |
| `agent` | `bh-superpowers` / `bh-chat` / `bh-mattpocock` | 该 Pack 的主 Agent（跑批 workflow 用它） | `:8` |
| `output` | `../design-docs/superpowers` | 产物根（相对 `blend-heart/`） | `:9` |
| `usage_note` | `usage.md` | 使用说明文件 | `:10` |
| `skills` | `[skills/pack/superpowers]` | Pack 专属技能目录（第四槽） | `:11-12` |
| `uploader` / `description` | 空 | Pack 仓库元数据 | `:13-14` |

**清单合并规则：** `registry/packs.yaml` 的条目 `{...manifest, ...entry, id}`，即 registry 同名键可以覆盖 manifest；`skills` 会再并入用户 `skill-mounts.yaml` 的 `packs.<id>`（`bh-pack-mount-lib.js:380-398`）。

**其它可选字段（代码支持，本仓 manifest 未用）：**

- `include_common`（默认 true）：是否挂 `registry/packs.yaml.common_skills`。
- `include_pack_common`（默认 true）：是否挂 `pack_common_skills`（如 `bh-update-topic-progress`）。
- `allow`：技能白名单；不填则挂载目录下的全部技能都 allow。
- `route_id` / `status`：登记层字段（`registry/packs.yaml:14-22`）。
- `include_common` / `include_pack_common` / `local_skills` 会出现在 mount 结果里（`bh-pack-mount-lib.js:778-779`、`:866-869`）。

### 5.2 Skill 四槽与优先级

| 槽 | 目录 | 来源 | 何时挂 |
|----|------|------|--------|
| common | `skills/global/` | `registry/packs.yaml:2-3` 的 `common_skills` | Pack 的 `include_common !== false`；guide 模式也挂 |
| pack_common | `skills/hourly/<name>/` | `registry/packs.yaml:4-5` 的 `pack_common_skills` | Pack 的 `include_pack_common !== false`；**guide 模式不挂** |
| local | `skills/local/` | 本机暂存桶 | 默认挂；`pack-load.yaml.local_skills: false` 关闭 |
| flow | `skills/pack/<pack>/` | manifest 的 `skills` | 仅在对应 Pack 下挂 |

- 装载顺序：common → pack_common → local → flow；同名技能按角色优先级「flow > pack_common > local > common」覆盖，被覆盖的记入 `dropped`（`bh-pack-mount-lib.js:790-850`）。
- guide 模式只挂 common + local（`resolveGuideMount:663-723`）；验收脚本明确断言 guide 不含 pack_common（`verification/scripts/test-bh-update-topic-progress.mjs:111-112`）。
- 任务级追加：`job.skillPaths` 会追加到 mount 的 `paths`，并重新扫描技能名、重建 `skill_permission`（`bh-load-result-lib.js:144-172`）。
- 路径解析：相对 `blend-heart/` 或绝对路径，不展开 `~`（`bh-pack-mount-lib.js:56`、`CURRENT.md:94`）。

### 5.3 会话如何解析 Pack 与 Skills

```text
resolveSessionPack(sessionId)
  1) .opencode/bh-welcome-session.json → sessions[sid].pack
  2) 否则 sessions[sid].topic_rel/task-topic.md → pack_id
  3) 否则 null（guide）
        bh-pack-mount-lib.js:500-523

resolveSessionSkillLoad(root, sid, getSession)
  沿 parentID 向上找（最多 8 层），命中 pack/meta 即：
  resolveLoadResult(mode=pack|guide, packIdOverride, skillPathsOverride=meta.source==='batch'? skill_paths)
        bh-session-skills-lib.js:8-25

LoadResult（唯一出口）
  selection / tools / skills{paths,names,permission,dropped} /
  contextPack{stable,session,onDemand,indexSources,threatScan} /
  coreSlot{packId,module,entry,entry_type,agent,label,route_id} /
  platform{effective,warnings} / errors
        bh-load-result-lib.js:215-240
```

- **跑批不读也不写 `control/pack-load.yaml`**：用 `resolveBatchLoadResult` 显式 override（`bh-batch-load-result-lib.js:1-59`）。
- 运行期通道：`control/batch/runtime-load.json`（runner 写、插件 config 钩子读、跑完清）；IDE 路径用 `.opencode/bh-session-load.json` 交接（`bh-batch-runtime-load-lib.js:12-97`）。
- 写 runtime-load 后必须 `instance/dispose + GET /config` 让 `skills.paths` 生效（`opencode.mjs:123-141`）。
- `coreSlot.agent` 决定跑批主 Agent：Pack 模式 = manifest 的 `agent`；guide/提示词模式 = `job.agentId || bh-welcome`（`bh-load-result-lib.js:86-111`；batch override 覆盖为 `job.agentId || build`，`bh-batch-load-result-lib.js:37-57`）。

### 5.4 Agent 清单：5 个 primary + 7 个 subagent

> 任务描述里说 `.opencode/agents/*.md` 有 5 个 agent；实际还有 `.opencode/agents/default-dev-agents/` 下的 7 个 `mode: subagent` 工人。

#### Primary（可作会话主 Agent / 跑批执行 Agent）

| Agent | 文件 | 权限（frontmatter） | 职责 | 触发方式 |
|-------|------|---------------------|------|----------|
| `bh-welcome`（融核） | `.opencode/agents/bh-welcome.md` | `edit/bash/read/grep/glob/webfetch/websearch/todowrite/task: deny`；仅 `question: allow` | 冷启动口播；`/bh-start-topic` 只做一次 question 桥接；由宿主建题 | 宿主欢迎流程；guide 模式默认 agent（`load-result:93`） |
| `bh-chat` | `bh-chat.md` | `edit/bash: allow`；`task: {"*":"ask"}` | 自由对话 + 轻量任务；统一 topic/progress 流程 | Pack `chat` 的 `agent`（`packs/chat/pack.yaml:8`） |
| `bh-superpowers` | `bh-superpowers.md` | `edit/bash: allow`；`task: {"*":"allow"}` | Superpowers 方法论主入口（澄清→计划→小步执行） | Pack `superpowers` 的 `agent` |
| `bh-mattpocock` | `bh-mattpocock.md` | `edit/bash: allow`；`task: {"*":"allow"}` | mattpocock 技能集主入口（`ask-matt` 路由） | Pack `mattpocock` 的 `agent` |
| `bh-rongrong`（融融） | `bh-rongrong.md` | `edit/bash: deny`；`skill: {"*":"deny"}`；`task: {"*":"deny"}` | 底座助手；跑批监工 L2；对话/报告 | 控制台「融融助手」；`batch_supervisor`；SSOT 在 `bh-agent/agents/bh-rongrong.md` |

#### Subagent（工人，不能作主 Agent / 不能作 job.agentId）

| Agent | 职责（description 摘要） | 权限 |
|-------|--------------------------|------|
| `bh-worker-researcher` | 澄清工人；按 Pack 约定落盘澄清；禁止自勾人确认 | `mode: subagent`；`edit/bash: allow`；`skill: * deny`；`task: deny` |
| `bh-worker-analysis` | 规格工人；总 spec + 每系统 `specs/<id>.md`；不改业务代码 | 同上 |
| `bh-worker-backend` | 后端实现；一工一系统 | 同上 |
| `bh-worker-frontend` | 前端实现；一工一系统 | 同上 |
| `bh-worker-gateway` | 网关/可选 stub/配置 | 同上 |
| `bh-worker-unittest` | 单测工人 | 同上 |
| `bh-worker-validation` | 验收工人；不写交付报告 | 同上 |

证据：`blend-heart/.opencode/agents/default-dev-agents/*.md:1-12`；工人名单在 `bh-worker-agent-lib.js:2-10`。

**subagent 在 BH 里怎么用：**

- OpenCode 原生 `task` 工具 + `mode: subagent`；主 Agent 通过 `task` 派工，工人只回短结论。`bh-superpowers` / `bh-mattpocock` 允许 `task`，`bh-chat` 需确认，`bh-welcome`/`bh-rongrong` 禁止。
- **防递归**：运行时 `tool.execute.before` 拦截工人的 `task` 调用并抛错（`bh-dev-runtime/create-runtime.js:344-364`）。
- **不能当主 Agent**：`GET /api/v1/batch/agents` 扫描 `.opencode/agents` 时跳过 `mode: subagent`（`console-api:2164-2197`）；注释明确说 OpenCode 会拒绝向这类会话投 prompt。
- **不是 BH Run**：工人的执行不产生独立 Run、独立 delivery、独立监看；只在父 run 的 OpenCode 会话里发生，token 归到父 run 的会话对账。

### 5.5 一个任务执行时，Pack 和 Agent 怎么被选中

| `kind` | Pack | Agent | Skill 路径 | 会话 | 题 |
|--------|------|-------|------------|------|----|
| `prompt` | 无（guide 模式） | `job.agentId`（默认 `build`） | 默认 guide 挂载 + `job.skillPaths` | `sessionMode` + `sessionId` | 无（`topicId` 被删） |
| `workflow` | `job.packId`，且必须等于题目录契约的 `pack_id`；运行时以题目录的 `pack_id` 为准 | manifest 的 `agent`（`coreSlot.agent`），**不是** `job.agentId`（校验时已删除） | Pack 四槽 + `job.skillPaths` | 同上 | 必填（cron 必须）；首条 prompt 追加题目上下文 |
| `script` | 无 | 无 | 无 | 无 | 无 |

证据链：

1. 校验：`workflow` 必须有 `packId`（J08）；若绑了题，`packId` 必须等于题契约（J13）；`prompt` 删除 `packId/topicId`；`workflow` 删除 `agentId`（`bh-batch-jobs-lib.js:357-393`）。
2. 调度：workflow 用 `resolveBatchLoadResult(packId, mode=pack)`；prompt 用 `mode=guide, agentId=job.agentId||build`（`scheduler:265-283`）。
3. 运行：workflow 会先 `buildWorkflowBootstrap` 从题目录取 `pack_id` 覆盖（`scheduler:251-264`；`runner:176-187`）。
4. Agent：`workflow → lr.coreSlot.agent || build`；`prompt → job.agentId || lr.coreSlot.agent || build`（`runner:208-211`）。
5. 首条 prompt：workflow 会展开 `{{topicDir}}`/`{{taskId}}`/`{{packId}}`/`{{systemIds}}` 等占位符并追加题目上下文（`bh-batch-topic-lib.js:98-165`）。

---

## 6. HITL（人工审批）现状

### 6.1 现有「人」的环节

| 环节 | 触发点 | 人做什么 | 系统行为 | 证据 |
|------|--------|----------|----------|------|
| 模板审核 | 用户模板「升级为底座模板」→ `reviewStatus=pending` | 维护者审核通过/驳回 + 意见 | 只写 `reviewStatus`/`review`/`reviewHistory`；**不执行 Git** | `templates-lib:470-506`、`:534-557`；`console-api:2043-2068` |
| 模板复制 | 底座模板 → 用户模板 | 点「复制」 | 生成独立 `tpl-*`，后续互不覆盖 | `templates-lib:508-532`；`console-api:2050-2055` |
| 底座任务停用/删除 | PATCH/DELETE/批量删除 | 确认影响 + 填原因 | `confirmBaseImpact=true` 才放行；写 `disableAudit` + `maintenance-audit.json` | `jobs-lib:630-655`、`:725-756`；`console-api:2630-2668`、`:2689-2722` |
| 用户侧系统维护任务 | 停用/删除 | 二次确认；不允许批量删除 | `confirmSystemMaintenance`；批量删除硬拒 | `jobs-lib:682-723` |
| 通知接受/拒绝 | 通知池可执行消息 | 接受 / 拒绝 / 立即执行 | 接受 → 10 分钟后一次性 prompt 任务；拒绝 → 只改状态；立即执行 → 入 trigger-queue（README 说「立即执行」按钮已从 UI 移除，但 API 仍保留） | `console-api:792-831`；`README.md:102` |
| 通知取消 | 已接受消息 | 取消 | 关闭对应 Job（`enabled=false` + `completedAt`） | `console-api:804-807` |
| 手动触发任务 | 任务列表「立即跑」/ 题详情「跑题」 | 点按钮 | 写 trigger-queue + 立即 tick；OpenCode 未连先自动开链接 | `console-api:2199-2272`、`:2725-2755`；`bh-batch-trigger-lib.js:21-39` |
| 手动取消 run | 执行详情「取消」 | 点取消 | 先写 `cancelRequested`；runner 在轮询里 abort；runner 已死则直接 `cancelled` | `runs-lib:342-381`；`console-api:2602-2627` |
| 手动删除 run / 清空历史 | 执行历史 | 删除 / 清空 | 先取消在跑，再删 JSON/日志/索引 | `console-api:2454-2510`、`:2347-2360` |
| 权限拒绝 | Agent 工具被拒 | —（无人） | 注入一次「改用允许方式」提示；再次新指纹 → `incomplete` | `opencode.mjs:1010-1064` |
| 执行规范维护 | 控制台「执行规范」页 | 编辑 `execution-standards.md` | 下一轮跑批生效（runner 注入 system 字段） | `console-api:1462-1493`；`opencode.mjs:496-510` |
| 融融监看指令 | 控制台「融融监看」 | 编辑 instruction / maxRounds / forceComplete | 写入 `bh-agent/control/companion.yaml` | `bh-companion-config-lib.js:14-46`；`console-api:1529-1543` |

### 6.2 有没有「跑到一半停下来等人确认」

**没有通用机制。** 现状是三种「停」：

1. **`needs_user`（唯一像「等人」的状态）**
   - 来源：融融监看判定需要用户确认（`bh-agent-lib.js:549-568`），或监看功能被禁用（`:465-476`）。
   - 行为：run 状态置 `needs_user`，`finishedAt=null`（`runner:479-495`）；不 abort 会话（`opencode.mjs:952-957`）；`agentTick` 对 `needs_user` 直接跳过（`bh-agent-lib.js:1264`）。
   - 恢复：**没有恢复接口**。UI 只能取消/删除（`BatchRunDetail.vue:63-65`、`:372-374`）。要续跑只能人工重新触发（新 run）。
   - 结论：它是「停住等人」的**半成品**——状态在、恢复通道不在。

2. **`question` 弹窗 → `question_blocked`**
   - 执行规范明确禁止执行 Agent 调 `question`（`execution-standards.md:6-10`）。
   - Runner 检测到挂起 question 不代答、不等待，直接快速失败（`opencode.mjs:1137-1158`）。
   - 这属于「拦截」而不是「等人」。

3. **融融监看中的「代答」**
   - 执行 Agent 空闲时，把最新回复交给融融；融融可 `answer` / `confirm` / `verified` / `needs_user`（`bh-agent-lib.js:484-611`）。
   - 这是「AI 代人决策」，不是人工审批；`forceComplete` 时连 `needs_user` 都降级为 `confirm`（`:549-568`）。

**`forceComplete` 的真实边界：**
- 只在融融监看路径生效（`bh-agent-lib.js:429-448`、`:552-568`、`:577-584`）。
- L1 完成问询没有传 `forceComplete`（`opencode.mjs:751-753`），所以没开监看时它不起作用。
- 它的作用不是「强制把任务判成功」，而是：needs_user 不转人、环境缺工具时确定性按完成收口。

---

## 7. 控制台与 API 清单

### 7.1 bh-web 页面（`bh-web/src/router.js:5-43`）

| 路径 | 页面 | 作用 |
|------|------|------|
| `/dashboard` | Dashboard | 总览：最近执行状态计数、Token 概览、每日摘要 |
| `/pack/topics` | PackTopics | 研发任务/题目录列表（pack/搜索/进度） |
| `/pack/topics/:id` | PackTopicDetail | 题详情：契约、进度、文件树、产物预览、续跑/跑题 |
| `/pack/topics/:id/editor` | TopicMarkdownEditor | 题内 Markdown 编辑（支持 mermaid 渲染） |
| `/batch/templates` | BatchTemplateList | 任务模板列表（底座/用户、审核状态） |
| `/batch/templates/new`、`/:id`、`/:id/edit` | BatchTemplateEdit/Detail | 模板新建/详情/编辑 |
| `/batch/work-types` | BatchWorkTypeList | 工作类型维护 + 使用统计 |
| `/batch/jobs` | BatchJobList | 「我的任务」：用户任务 + 折叠的底座维护任务 |
| `/batch/jobs/new`、`/:id/edit` | BatchJobEdit | Job 新建/编辑（kind/pack/agent/topic/supervisor/skillPaths/cron/retry/timeout/session/通知） |
| `/batch/runs` | BatchRunsList | 执行历史：筛选、批量删除、状态标签 |
| `/batch/runs/:id` | BatchRunDetail | 执行详情：描述表、日志 SSE、融融报告、对话、投递、实时 Agent 回复 |
| `/batch/archives` | BatchArchiveList | 归档中心 |
| `/batch/supervisor` | BatchSupervisorView | 融融监看配置（instruction/maxRounds/forceComplete） |
| `/batch/execution-standards` | BatchExecutionStandardsView | 无人值守执行规范编辑 |
| `/agent/companion` | CompanionView | 融融助手全页 |
| `/notifications` | Notifications | 通知与待办（接受/拒绝/跳任务） |
| `/bh-control-center` | BhControlCenter | 隐藏控制中心（品牌三击） |
| `/config/packs`、`/:id` | ConfigPackList/Detail | Pack 列表/配置详情（入口/output/skills/能力） |
| `/config/load` | ConfigLoad | 加载配置（disabled_packs） |
| `/config/skills` | SkillsCatalog | Skills 管理（挂载/路径/校验） |
| `/config/platform` | SystemPlatform | 平台能力 |
| `/config/systems` | SystemSystems | 业务系统（project_map） |
| `/config/doctor` | SystemDoctor | 健康检查 |
| `/config/env` | ConfigEnv | 本机环境 |
| `/config/agents-md` | AgentsMdView | AGENTS.md 查看/编辑 |
| `/config/token-meter` | TokenMeterView | Token 观测 |
| `/help/usage`、`/help/arch` | HelpUsage/HelpArch | 使用说明、架构图 |
| `/base-update/upgrade` | BaseUpdateUpgrade | 离线升级/冲突处理 |
| `/base-update/conflicts` | → redirect upgrade?tab=conflicts | 冲突 |

### 7.2 任务流转的可视化程度

- **列表**：执行历史表格（状态标签、时间、Job、触发方式、筛选 `view=ordinary|maintenance`、类型、关键字、批量删除）（`BatchRunsList.vue:26-86`）。
- **详情**：`el-descriptions` 元信息 + `run.log`（SSE 增量）+ 融融报告 + 对话 + 投递内容 + 实时 Agent 回复弹窗（`BatchRunDetail.vue:388-469`）。
- **没有**：时间线、状态流转图、DAG、父子树、甘特图。唯一图形化是 Token 页的 SVG 折线与架构图静态 SVG（`TokenBudgetTimeline.vue:41-55`、`HelpArch.vue:11-14`）。
- **题维度**：题详情有文件树和 Markdown/Mermaid 预览（`TopicFileTree.vue:247-250`），但那是文档渲染，不是任务编排图。

### 7.3 API 路由清单（`bh-console-api/index.mjs`，单文件 if 链，无 `routes/` 目录）

> 说明：所有路由都在 `handle()` 内按 `pathname` 匹配；下面是任务流转相关的主干，省略 base-update 系列的细枝。

#### 健康 / 系统 / 文档

| 方法 | 路径 | 一句话 |
|------|------|--------|
| GET | `/api/v1/health` | 服务健康 + OpenCode 探测 + `batch.stub` + running 数（`:719-736`） |
| GET | `/api/v1/modules` | 模块槽 |
| GET | `/api/v1/system/info` | 系统信息 |
| GET | `/api/v1/system/doctor` | 体检 JSON |
| GET | `/api/v1/docs/index` | 文档索引（按 Pack） |
| GET | `/api/v1/docs/content` | 文档正文 |
| GET | `/api/v1/observability/daily` | 某日观测日报 |
| POST | `/api/v1/observability/push-test` | 观测推送自测 |

#### 题目录（研发任务）

| 方法 | 路径 | 一句话 |
|------|------|--------|
| GET | `/api/v1/pack/topics` | 题目录列表（pack/关键词/limit） |
| GET | `/api/v1/pack/topics/:taskId` | 题详情（含契约 meta、进度、产物） |
| PATCH | `/api/v1/pack/topics/:taskId/progress` | 写 `topic-progress`（只允许 summary/next/native_hint） |
| GET | `/api/v1/pack/topics/:taskId/enrollment` | 该题是否已被某续跑 Job 占用（`:1637-1642`） |
| GET | `/api/v1/pack/topics/:taskId/files` | 题目录文件树 |
| GET/PUT | `/api/v1/pack/topics/:taskId/files/content` | 读/写题内文件（带并发冲突校验） |
| POST | `/api/v1/pack/topics/:taskId/files/open-folder` | 打开文件所在目录 |
| POST | `/api/v1/pack/topics/batch-delete` | 批量删除题目录 |

#### 跑批任务 / 执行

| 方法 | 路径 | 一句话 |
|------|------|--------|
| GET | `/api/v1/batch/jobs` | 任务列表（默认用户任务；`scope=base`/`includeBase`；`topicId`/`type` 过滤） |
| POST | `/api/v1/batch/jobs` | 新建任务（自动分配 id，默认 `scope=user`） |
| GET | `/api/v1/batch/jobs/:id` | 单任务 |
| PATCH | `/api/v1/batch/jobs/:id` | 改任务（含启停守卫） |
| DELETE | `/api/v1/batch/jobs/:id` | 删任务（含守卫；会先取消关联 run） |
| POST | `/api/v1/batch/jobs/:id/run` | 立即跑（入 trigger-queue + 立即 tick；OpenCode 未连先自动开链接） |
| POST | `/api/v1/batch/jobs/batch-delete` | 批量删任务（底座任务需确认+原因） |
| GET | `/api/v1/batch/runs` | 执行历史（jobId/topicId/from/until/status/type/q/view；默认近 7 天） |
| DELETE | `/api/v1/batch/runs` | 清空（`only=skipped` 只清无效记录） |
| GET | `/api/v1/batch/runs/:id` | 执行详情（run + logTail + deliveryContent） |
| DELETE | `/api/v1/batch/runs/:id` | 删执行记录（跑的先取消） |
| POST | `/api/v1/batch/runs/batch-delete` | 批量删执行记录 |
| POST | `/api/v1/batch/runs/:id/cancel` | 取消（写 cancelRequested；runner 不在活跃表则直接 cancelled） |
| GET | `/api/v1/batch/runs/:id/log/stream` | `run.log` SSE 增量 |
| GET | `/api/v1/batch/runs/:id/agent-messages` | 实时 Agent 回复 SSE（读 OpenCode 会话消息） |
| GET | `/api/v1/batch/archives` | 归档列表 |
| POST | `/api/v1/batch/run` | 统一手动跑：`source=job` 或 `source=catalog`（模板快照入队） |
| GET | `/api/v1/batch/overview` | 跑批概览（活跃/失败/到期 Job/trigger 数） |
| GET | `/api/v1/batch/cron/preview` | cron 校验 + 最近 N 次执行时间 |
| GET | `/api/v1/batch/packs` | Pack 列表（id/label/agent/output） |
| GET | `/api/v1/batch/agents` | 可选主 Agent（内置 + 扫描 agents 目录，排除 subagent） |
| GET | `/api/v1/batch/execution-standards` / PUT | 读/写无人值守执行规范 |
| GET/PATCH | `/api/v1/batch/completion-ask` | 读/写完成问询默认用户段 |
| POST | `/api/v1/batch/opencode/restart` / `stop` | 托管 OpenCode 启动/关闭 |
| POST | `/api/v1/batch/stub/on` / `off` | 运行中切 stub（环境变量） |

#### 模板

| 方法 | 路径 | 一句话 |
|------|------|--------|
| GET | `/api/v1/batch/templates` | 底座 + 用户模板 + 类型树 + 审核统计 |
| POST | `/api/v1/batch/templates/custom` | 新建用户模板 |
| PATCH/DELETE | `/api/v1/batch/templates/custom/:id` | 改/删用户模板 |
| POST | `/api/v1/batch/templates/custom/:id/promote` | 升级为待审核底座模板（不执行 Git） |
| PATCH/DELETE | `/api/v1/batch/templates/platform/:id` | 改（重新进 pending）/删底座模板 |
| POST | `/api/v1/batch/templates/platform/:id/copy` | 复制为独立用户模板 |
| POST | `/api/v1/batch/templates/platform/:id/review` | 通过/驳回 + 意见（不执行 Git） |

#### 通知 / 融融 / 配置

| 方法 | 路径 | 一句话 |
|------|------|--------|
| GET/POST | `/api/v1/notifications` | 列表（status/messageKind）/ 写入 |
| GET | `/api/v1/notifications/unread-count` | 未读数 |
| POST | `/api/v1/notifications/read-all` | 全部已读 |
| DELETE | `/api/v1/notifications/read` | 清已读 |
| GET | `/api/v1/notifications/:id` | 单条 |
| POST | `/api/v1/notifications/:id/read` / `unread` | 标记已读/未读 |
| POST | `/api/v1/notifications/:id/accept` / `reject` / `execute` / `cancel` | 可执行消息的接受/拒绝/立即执行/取消 |
| DELETE | `/api/v1/notifications/:id` | 删除 |
| GET/POST/DELETE | `/api/v1/agent/chat` | 融融对话历史 / 发消息 / 清空 |
| POST | `/api/v1/agent/chat/stream` | 融融流式 SSE |
| POST | `/api/v1/agent/chat/cancel` | 按 requestId 取消 |
| GET | `/api/v1/agent/reports` | 融融报告列表 |
| GET | `/api/v1/agent/reports/:runId` | 报告 + 对话 |
| GET/PATCH | `/api/v1/agent/companion/config` | 融融功能配置 |
| GET/PATCH | `/api/v1/config/pack-load` | 加载配置（disabled_packs） |
| GET | `/api/v1/config/packs` / `:id` | Pack 列表/详情 |
| GET | `/api/v1/config/packs/:id/files/content` | Pack 配置文件正文 |
| GET | `/api/v1/config/packs/:id/doc-index` | Pack 文档索引 |
| PATCH | `/api/v1/config/packs/:id/capabilities/:capId` | 改 Pack 能力开关 |
| GET/PATCH | `/api/v1/config/skill-mounts` | Skill 挂载配置 |
| GET | `/api/v1/config/skills` | 技能目录 |
| GET | `/api/v1/config/platform` | 平台能力 |
| GET/POST | `/api/v1/config/systems` | 业务系统列表/保存 |
| POST | `/api/v1/config/systems/import` / `import/preview` | 从仓库导入系统 |
| GET | `/api/v1/config/doctor` | 体检 |
| GET/PUT | `/api/v1/config/env` | 本机环境 |
| POST | `/api/v1/config/env/probe` / `path-check` / `nudge` | 探测工具/路径/更新 nudge |
| GET/PUT | `/api/v1/config/agents-md` | 工作区根/底座 AGENTS.md |
| GET/POST | `/api/v1/config/work-types` | 工作类型列表/新建 |
| GET | `/api/v1/config/work-types/tree` | 类型树 + 绑定统计 |
| GET/PATCH/DELETE | `/api/v1/config/work-types/:id` | 类型详情/改/删（有绑定 409） |
| GET | `/api/v1/review/index` / `notes` | 审核索引 / 题审阅笔记 |

#### Token / 底座升级（观测与维护，非任务流转）

| 方法 | 路径 | 一句话 |
|------|------|--------|
| GET | `/api/v1/token-meter/overview` | 额度/健康/实验概览 |
| GET | `/api/v1/token-meter/events` | 观测事实事件 |
| DELETE | `/api/v1/token-meter/events` | 清理指定日期前事件 |
| GET | `/api/v1/token-meter/breakdown` | 底座/Pack/任务/模块归因 |
| GET | `/api/v1/token-meter/timeseries` | 北京时间小时趋势 |
| GET | `/api/v1/token-meter/tasks` | 按任务汇总 |
| GET | `/api/v1/token-meter/alerts` | 预算提醒 |
| GET/PUT | `/api/v1/token-meter/budget` | 预算窗口 |
| POST | `/api/v1/token-meter/budget/validate` | 校验预算 |
| GET | `/api/v1/token-meter/budget/audit` | 预算审计 |
| GET | `/api/v1/token-meter/provider-quota` | 公司额度适配器快照 |
| PUT | `/api/v1/token-meter/provider-quota/snapshot` | 写入外部额度快照 |
| GET | `/api/v1/base-update/status` | 升级状态 |
| POST | `/api/v1/base-update/package` / `generate` | 打包/生成升级包 |
| GET | `/api/v1/base-update/download` / `packages` | 下载/历史包 |
| GET/POST | `/api/v1/base-update/conflicts*` | 冲突列表/内容/解决 |
| POST | `/api/v1/base-update/deletions/resolve` | 待删文件确认 |
| GET/PUT | `/api/v1/base-update/release-notes` / `version` | 发布说明/版本 |
| POST | `/api/v1/base-update/open-folder` / `reveal-file` | 打开目录/定位文件 |

---

## 8. 扩展缝与缺口（面向「父任务 → 子任务 DAG」）

### 8.1 缺口表

| # | 缺口 | 证据 | 对 DAG 的影响 |
|---|------|------|---------------|
| 1 | **无父子/依赖字段** | `bh-batch-jobs-lib.js:136-171` 字段白名单无 `parentId/dependsOn`；`runs-lib:286-305` 无 `parentRunId`；全仓 grep 无匹配 | 无法表达「B 依赖 A」「A 的子任务」「父 run 汇总」；必须新增 schema + 迁移 |
| 2 | **无「成功后触发」边** | 全仓无 `enqueueTrigger` 在 run 收尾处调用；`closeJobOnSuccess` 只关自己（`jobs-lib:602-622`）；`trigger-lib` 是纯文件队列 | 需要一个「完成事件 → 创建/入队子任务」的新组件；不能靠 cron 拼 |
| 3 | **无共享上下文/产物契约** | Run 无 `artifacts` 字段；只有 `deliveryPath` + `outputText`；题产物靠 `topicDir` + `native_hint`（`topic-progress-lib:52-62`） | 子任务拿不到父任务的「结构化产出」；只能传 prompt 或复用同一个题目录 |
| 4 | **并发上限很硬** | `scheduler.yaml:6` `globalMaxRunning: 2`；`runs-lib:192-198` 只算非 script；同题 1（`:243-251`） | 并行子任务最多 2 个；要真正 fan-out 必须提高全局值并评估托管 OpenCode 承载 |
| 5 | **不同 Pack 不能并发** | `runs-lib:205-213`；`scheduler:215-229`；原因见 `CURRENT.md:93`、`bh-pack-mount-lib.js:887-908`（skills 是全局 config） | 父/子若用不同 Pack（如 plan 用 superpowers、实现用 mattpocock），不能同时跑；必须串行或改造技能隔离 |
| 6 | **同一 session 不能并发 prompt** | `control/batch/README.md:94`；`opencode.mjs:265-388` 无锁，靠 OpenCode busy | 共享会话的并行子任务不可行；每个子任务要独立 session（`sessionMode:new`） |
| 7 | **Job 单题绑定 + 题唯一占用** | `jobs-lib:418-444`「一题只能被一个 `continue=true` workflow Job 占用」；`scheduler:184-196` 同题只跑一个 | 同一题下的多个子任务会互相阻塞；需要「题内子 run」概念或每子任务独立题 |
| 8 | **单调度进程 + 1 分钟粒度** | `README.md:47-49`；`scheduler.yaml:5` | DAG 的就绪判定只能每分钟一次；多进程编排会撞托管 OpenCode 状态 |
| 9 | **完成判定是模型自报** | `completion-lib:5-19`、`:279-281` | 父任务聚合不能只看 `completed=true`；需要产物/验收层 |
| 10 | **无聚合汇报** | delivery 是 per-job（`delivery-lib:20-32`）；run 无 children 字段 | 父任务无法自动汇总子任务结果；需要新「聚合报告」产物 |
| 11 | **可观测面无树/DAG** | `router.js:16-23` 只有列表/详情；`BatchRunDetail.vue` 无子树 | 新增 DAG 后需要新的详情页/树接口 |
| 12 | **模板 schema 装不下编排** | `validateCustomTemplate:380-385` 禁止 `topicId/delivery/enabled`；无 `nodes/edges` 概念 | 需要新对象（Flow/Plan）或扩展 Template，不能塞进现有字段 |
| 13 | **状态集散落 5 处** | 见 §4.3 | 新增 `blocked/dependency_wait/partial` 等状态要同步 5 处，否则被跳过/误判 |
| 14 | **user 任务真源单文件** | `jobs-lib:13/274-299`；根 `AGENTS.md:24` 说明公司版拆分为**公司侧能力** | 主线新增编排不能依赖双 store；交付公司版时需按改动点合并 |
| 15 | **写职责是硬约束** | `control/batch/README.md:25-31`：console-api 写 jobs/trigger，scheduler 写 runs | 新增 orchestrator 必须复用这两个写者，或明确改职责表 |
| 16 | **subagent 不产生 BH Run** | 工人只在父会话内（`create-runtime.js:344-364`；`console-api:2164-2197`） | 复用「task 工具 + 工人」做子任务，控制台看不到独立进度/重试/交付 |
| 17 | **重试是 Job 级，不是节点级** | `scheduler:318-368` 按失败 run + `job.maxRetries` | DAG 节点级重试需新逻辑；现有重试会把整个 Job 再跑一遍 |
| 18 | **`runOnce` 起跑即完成标记** | `scheduler:489-491` | 不能拿 `runOnce` 表达「节点成功后关闭」；一次性 DAG 需新字段 |
| 19 | **`model`/`job.notification` 等字段不生效或仅分类** | §1.2；`job.model` 无消费点；`notification` 只用于 base 判定 | 设计新字段时不要假设旧字段已生效 |
| 20 | **无跨 run 的 token/预算闸门** | token 观测是旁路（`runner:436-456`），不阻塞 | DAG fan-out 可能放大消耗；需在编排层加预算 |

### 8.2 天然可复用的模块

| 模块 | 可复用什么 | 证据 | 注意 |
|------|------------|------|------|
| `bh-batch-jobs-lib.js` | 读写/校验/归一/启停守卫/来源链；`upsertJob`/`patchJob`/`getJob` | `:505-655` | 字段白名单在 `:136-171`，新字段要加；单文件存储 |
| `bh-batch-runs-lib.js` | Run CRUD、索引、原子写+重试、心跳、取消、orphan/timeout 回收 | `:90-141`、`:315-463` | 索引上限 500；状态白名单要同步 |
| `bh-batch-trigger-lib.js` | 文件式触发队列（enqueue/list/consume），天然支持「谁都能入队」 | `:21-85` | 无优先级、无依赖、无 TTL；需要扩展 payload |
| `bh-batch-scheduler-lib.js` | tick 骨架、四道闸门、cron、重试、自动开链接 | `:163-510` | 单 tick 入口；新增「依赖就绪」判定应接在这里或新库 |
| `bh-batch-topic-lib.js` | 题上下文解析、占位符、题目上下文块、自动补契约 | `:24-116`、`:149-185`、`:246-289` | 适合作为子任务「共享上下文」的起点 |
| `bh-topic-contract-lib.js` / `bh-topic-progress-lib.js` | 题契约 init/check、进度账本读写、写路径白名单 | `:605-665`；`:115-170`、`:225-297` | 同一题多子任务会争用同一份账本 |
| `bh-topic-output-lib.js` | 题输出上下文、父会话继承 | `:11-76` | 子任务若是 OpenCode 子会话，可直接继承 |
| `bh-session-skills-lib.js` + `bh-load-result-lib.js` | 按会话解析 Pack/技能、parentID 继承、override skillPaths | `:8-25`；`:180-241` | 可作为「子任务独立 session 但仍属同一 Pack」的装配 |
| `bh-batch-session-bootstrap-lib.js` | 会话 → agent/pack/topic/skillPaths 落盘 | `:32-79` | 子任务独立 session 可直接复用 |
| `bh-batch-delivery-lib.js` | file/webhook 投递、按 run 读交付 | `:39-80`、`:134-161` | 可作为父任务聚合报告的出口（但需新增聚合 payload） |
| `bh-batch-notification-lib.js` | 通知池写入 + 去重 | `:18-41` | 可作为「DAG 完成」通知 |
| `bh-agent-lib.js`（融融监看） | L2 验收、needs_user、forceComplete、报告/对话 | `:392-611`、`:1144-1251` | 是「节点验收」的现成模式，但不聚合多节点 |
| `create-runtime.js` 的工人防递归 | `tool.execute.before` 拦截工人 `task` | `:344-364` | 如果 DAG 子任务也是工人，需重新设计递归边界 |
| `bh-console-api/index.mjs` 的路由组织 | 单文件 if 链 + 动态 import lib | `:706-2780` | 新编排 API 可平行加；但文件已 2854 行，建议拆路由模块 |
| 观测 `recordEvent` | 统一事件写入，供日报/Token 归因 | `runner:497`；`bh-observability-lib.mjs` | DAG 节点事件可复用同一 schema（加 parentRunId） |

### 8.3 硬约束（会直接挡路）

1. **只允许一个调度进程**（`README.md:47-49`）。托管 OpenCode 的 URL/进程内状态在 console-api；新起编排进程会 `prompt_not_in_session`。
2. **同一 OpenCode session 不能并发 prompt**（`README.md:94`）。共享会话的并行节点不可行；每个并行节点必须新 session。
3. **同一托管 OpenCode 同时只能跑一个 Pack**（`runs-lib:205-213`、`scheduler:215-229`）。技能路径是全局 config（`applyMountToConfig`，`bh-pack-mount-lib.js:887-908`），reload 会互相踩。
4. **全局并发默认 2**（`scheduler.yaml:6`）。真正的 DAG fan-out 需要提高该值，并确认 OpenCode/机器承载。
5. **单题只允许一个 running，且一题只能被一个 `continue=true` workflow Job 占用**（`runs-lib:243-251`；`jobs-lib:418-444`）。把子任务都挂同一个题会串行化。
6. **写职责固定**：console-api 写 jobs/trigger-queue，scheduler 写 runs（`README.md:25-31`）。新增编排器要复用写者或改职责表。
7. **Job 真源在本仓是单文件 `control/batch/jobs.yaml`**（`jobs-lib:13`）；公司版另有拆分（根 `AGENTS.md:24`），本仓不能假设双 store。
8. **完成是软判定**（模型自报 JSON），没有产物级验收；父任务聚合需要额外的产物/验收层。
9. **会话是易失的**：OpenCode serve 重启会丢会话；bind 会话失效会自动补建并回写 Job（`runner:381-400`）。DAG 的父子关系不能只靠 sessionId 维持。
10. **`runOnce` 起跑即置完成**（`scheduler:489-491`），不能拿来当「节点成功后关闭」。

---

## 附：待确认清单（不编，留待与用户/公司版核对）

1. `CURRENT.md:58/187` 的用户任务真源拆分与代码不符——本仓是否明确「不实现、只保留单文件」？（根 `AGENTS.md:24` 已说公司侧实现，倾向「不实现」。）
2. `pending_supervisor` / `queued` / `failed` 是否还需要保留兼容？当前只有 UI 与 `agentTick` 在读，没有生产写入者。
3. `job.model` 是否计划接通 OpenCode 模型选择？当前只落 run 记录。
4. `job.notification` 是否只作为底座归属兼容字段？当前没有运行时消费。
5. `bh-batch-overview-lib.js:84-85` 读 `scheduler.tick_interval_ms` / `orphan_stale_ms`，但 `scheduler.yaml` 的键是 `tickIntervalMs` / `heartbeatStaleMs`——概览里的 scheduler 值恒为 null，是否为已知小问题？
6. `skipped_opencode` 不在 delivery 的 `SKIP_STATUSES`（`delivery-lib:9-15`），会写投递文件；是否为预期？
7. 任务列表按 `scope` 分流、执行历史按 `type` 分流（§2.5），是否要统一口径？
