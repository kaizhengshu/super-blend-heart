# J · blend-heart 底座的设计原则、不变量与代价

> 2026-11-22 · **只读提炼，未改任何代码**。目的：给「与 DeepSeek Super-agent 做架构映射」一份**不可丢清单**；功能清单见 [A-BH能力盘点.md](./A-BH能力盘点.md)，本文不复述功能。
> 证据缩写（均在 `design-blend-heart/` 下）：**CUR**=`CURRENT.md` · **ARCH**=`specs/2026-07-23-底座架构-需求讨论.md` · **CON**=`specs/2026-08-06-控制台与跑批-design.md` · **AP**=`specs/2026-09-11-删除active-pack按题解析-设计.md` · **TO**=`specs/2026-09-17-pack-topic-output.md` · **JS**=`specs/2026-09-24-jobs-store-split-设计.md` · **OC**=`specs/2026-08-24-opencode托管自愈-设计.md`。代码路径相对仓库根；`paths`/`task-frontmatter` 在 `blend-heart/standards/dev/` 下。

## 1) 一页结论（5 条）

1. **BH 是窄腰，不是能力集合。** 所有能力都在「选择 → 登记 → 装载 → LoadResult」这条腰上过一遍，宿主与 Runner 只准消费、不准另立真相（ARCH:444-451、499-519）。腰越窄，换宿主越便宜。
2. **能进化的一律做成数据，只有「装载」与「写职责」做成代码。** Pack、技能、规范、作业、题契约都是可审可 diff 的文件；代码只保留分发逻辑与门禁（ARCH:450、570）。
3. **会话是方法边界，题是连接键，产物根是 Pack 的属性。** 三者不混：会话定「用哪套方法」（AP:9-13），题定「这是哪件事」（paths:22-23），Pack output 定「写哪」（TO:7）。
4. **每份真源一个写者，写者收敛到一个进程。** 写职责按进程切（CON:78-84），升级只按归属覆盖（JS:38-53）；**读路径永不自作主张写回**（JS:80-88、174-184）。
5. **完成判定承认自己是软的，权限/契约失败必须是硬的。** 完成 = 结构化握手 + 有上限的监看；权限拒绝 = 一次替代提示后立即失败（`bh-batch-runner/opencode-completion-lib.mjs:5-19`、`opencode.mjs:1010-1022`）。

## 2) 北极星与边界

**为谁**：开发/测试/产品等是价值终点；维护同学是过程保障（ARCH:184-187）。
**解决什么**：底座提供「稳定、现成、可持续进化的 AI 工作环境」，让人专注任务，而不用追 AI 工具变（ARCH:178-182）。「稳定」有具体定义：**协议稳定、内容进化、接入口固定、低层不日常乱动**（ARCH:182）。

| 是底座（L1–L4） | 不是底座 |
|---|---|
| `blend-heart/` | 业务仓（L5，只认系统 ID）· `../design-docs/`（题产物）· `../test-blend-heart/`（夹具）· `../design-blend-heart/`（设计记忆） |

（边界表：CUR:15-22；分层结构：ARCH:333-377。）

| 层 | 职责（一句话） | 现仓落点 |
|---|---|---|
| L1 入口面 | 选择、运维台、定时入口——**人的动作**，不是装载逻辑 | `control/`、`@bh-welcome`、控制台 |
| L2 控制面核心 | 登记册 + 装载器 + 核心槽位 + 批跑/压缩/钩子；**主循环不在这里** | `registry/`、`packs/`、`.opencode/lib` |
| L3 支撑内容 | 规范、研发系统信息、协议内核、AGENTS 透镜 | `standards/`、`docs/`、`AGENTS.md` |
| L4 适配层 | 宿主适配器、批跑 Runner、知识中台适配；**只消费契约** | `.opencode/`、`tools/bh-batch-runner` |
| L5 任务现场 | 业务仓、题产物、Wiki 生成物——**底座外** | `project_map` 路径、`../design-docs/` |

（落点对应：ARCH:379-395、CUR:28-38。）

**为什么业务仓与产物必须放在底座外**——四层理由，逐层加重：
1. **可升级**：底座要能被离线包/`git pull` 替换；用户数据在底座里，就会在升级时被覆盖或阻塞（JS:9-20 是真实故障记录，不是假想）。
2. **可提交**：业务仓路径与本机绝对路径不得进可提交文件（根 `AGENTS.md` §3 MUST NOT；TO:7「绝对路径只进入会话上下文，不写入可分发配置」）。
3. **可归属**：产物属「题」不属底座；底座不控 Pack 正文路径（paths:27-33）。
4. **可换宿主**：L5 是宿主执行会话的现场，底座搬家时 L5 不动（ARCH:372-376）。

本文反复用一条判据：**「换个环境还成立吗？」** 成立→能力（要合并）；不成立→环境适配（各自维护）。

## 3) 六个核心不变量

### I1 · 单一装载出口：`resolveLoadResult()` 是唯一出口

- **内容**：`selection → registry → resolveLoadResult → LoadResult`（P3 五字段：`selection`/`tools`/`skills`/`contextPack`/`coreSlot`）；宿主适配器与 Runner 只消费它，适配器内不得有「为何这样装载」的第二真相。
- **为什么**：换宿主/换 Runner 时控制面不搬家；调试只有一个断点；能力可见性可审计；「未登记 ≠ 官方能力」（P0.4）。
- **刻意不进配置的东西**：全局 `active_pack`/`default_pack`、`loadPolicies`/`runtimeHints` 杂项袋、Pack 私有批跑入口与门禁、投递真相——它们被分到作业、`contextPack` 或台账，不进装载契约（AP:12-13；ARCH:501、523-530；CON:520、524）。
- **代价**：每个新能力都要走一遍装载，不能「顺手加个全局开关」；适配器本地优化空间被压缩；协议已轻微漂移——实现多出 `platform` 字段与 `_mount` 内部字段（`blend-heart/.opencode/lib/bh-load-result-lib.js:228-239`），P3 只定义了五字段。
- **证据**：ARCH:448-451、499-519、528；`bh-load-result-lib.js:1-7,174-241`；CUR:61。

### I2 · 依赖只许向下，任务现场在底座外

- **内容**：L1 入口（选择/运维台/定时）→ L2 控制面核心（登记/装载/核心槽位/批跑与横切）→ L3 支撑（规范/研发系统信息/协议内核）→ L4 适配（宿主/Runner/知识中台）→ L5 现场（业务仓/题产物）。依赖只向下。
- **为什么**：分层回答的是「维护时改哪」，不是「功能放哪」；L5 在外，底座才能升级、复用、换宿主。
- **代价**：跨层语境要重复表达（路径知识同时出现在 config、prompt、lib）；只能靠规范与 review 约束，没有编译期强制；L5→L2 的回流（题 → 调度）本质是「读数据」，边界很容易被写成「顺手写数据库」。
- **证据**：ARCH:449（P0.2）、457（P1.1）、333-377；CUR:28-38。

### I3 · 一个会话一个 Pack，按会话/题解析，无全局默认

- **内容**：Pack 决定 skills、系统提示、工具与产物根；`kind=workflow` 的 Agent **不单独选**，随 Pack 绑定（CON:155、187、318）。会话所属 Pack = welcome 映射 → 题 `pack_id` → `null`；无 Pack 只挂 guide，**不落 default_pack**。交接文件 `.opencode/bh-session-load.json` 是单槽；同 session 不换 Pack，换方法 = 新开题（task-frontmatter:45）。
- **为什么**：全局 `active_pack` 会把 A 题的技能/上下文漏给 B 会话（已实际发生，故删除）；给默认 Pack 等于偷偷给权限。
- **代价**：交接单槽，`写 → reload → 建会话` 非原子，要「路由中锁」兜底（AP:24-26、64-67）；「会话创建时快照配置」的假设被实测否定，另补会话级 skill 隔离（AP:4）；不能按轮切 Pack。
- **证据**：CUR:46、73；AP:9-13、21-26、53；`bh-pack-mount-lib.js:453-523,877-880`。

### I4 · 题（topic）是唯一跨面 join key

- **内容**：`task-topic.md` = 身份证（`task_id`/`pack_id`/`system_ids`/`locked`）；`topic-progress.md` = 桥接账本（`summary`/`next`/`native_hint`）。一题一目录、一题一 job、同题不并行、产物落「Pack output 下本题目录」。
- **为什么**：「续跑什么」必须是可读数据，不能依赖模型记忆；会话、job、run、通知、产物都能按同一个 id 归因；人扫目录也能认出来。
- **代价**：同题串行 = 并发上限；契约要生成且可能错（CUR:172 的告警分型就是为它打的补丁）；错放产物要靠 `native_hint` 对账，展示与索引变复杂（TO:40-46）；cron 不支持多题（CON:397-398）。
- **证据**：`task-frontmatter.md:3,12-14,45`；`paths.md:18-33`；CON:344、395-401；TO:7；CUR:59。

### I5 · 每份真源一个写者，写者收敛到一个进程

- **内容**：console-api 写 `jobs.yaml`/`trigger-queue`；scheduler 写 `runs/`/`runs-index`；Runner 只写本次 run 的日志、心跳与会话 id，不改作业（CON:375-380）。批跑不得改 `pack-load.yaml`（CON:78-84、`blend-heart/control/batch/README.md:25-32`）。系统运维/用户任务拆两个 store，按归属路由写、同 id 搬家（JS:70-78）；迁移**显式调用**，读路径无副作用（JS:80-88）。
- **为什么**：文件型 SSOT + 多进程 = 丢更新；「谁能覆盖」比「放哪」更能解释升级安全（JS:32）。
- **代价**：进程边界变成运维负担（重启顺序、残留进程）；单写者 = 单点；读侧不能自愈，只能等启动迁移（JS:145-160）；一次「读时顺手迁移」就真的丢过一条任务（JS:174-184）。
- **证据**：CON:78-84；`control/batch/README.md:25-32,47-49`；JS:38-53、80-88、145-160、174-184。

### I6 · 软完成、硬拒绝（两层判定分离）

- **内容**：完成 = 执行 Agent 按固定 JSON 自报 `batch_completion` **+** 监看 Agent 判 `verified/needs_user/confirm/answer`；两者都有上限（`completionMaxAsks` 默认 3、监看 `maxRounds` 默认 5）。权限拒绝 = 同一 session 只注入一次替代方式提示，出现新指纹直接失败。
- **为什么**：「做完了」无法被文件系统证明，只能被追问与验收；而「权限拒绝」是环境事实，重试不会变成功，只会烧 token 并掩盖真因。
- **代价**：多花回合与 token；软判定必然误判，forceComplete/环境阻塞就是为堵死循环打的补丁（`opencode-completion-lib.mjs:22-25`、`bh-supervisor-prompt-lib.js:27-36`）；完成质量取决于监看模型，弱模型下要加确定性兜底。
- **证据**：`opencode-completion-lib.mjs:5-19`；`control/batch/runner.yaml:13`；`bh-agent-lib.js:400,451`；`opencode.mjs:1010-1022,1264-1303,1416-1444,1512-1527`；`bh-supervisor-prompt-lib.js:13,31-36`；CUR:137。

## 4) 跑批与状态机

**Job / Trigger / Run 三面分离**（CON:285-295、450-477）：

| 面 | 拥有者 | 真源 | 不拥有 |
|---|---|---|---|
| Job | 控制台 API（人/模板创建） | `control/batch/jobs.yaml` + 用户目录 store | 跑态 |
| Trigger | console-api 入队、scheduler 到点 | `trigger-queue/<id>.json` | 执行 |
| Run | scheduler 建与收，Runner 推执行事实 | `runs/<runId>.json` | 作业为何这样配 |

- **设计枚举**：`running → success | error | cancelled | timeout`；闸门产生 `skipped_overlap | skipped_global_busy | skipped_topic_busy`；零匹配 `no_match`；心跳过期 `orphan_failed`；终态才释放 topic 与全局配额（CON:342、424-446）。
- **实现枚举已分层漂移**：runner 另有 `skipped_opencode`、`needs_user`、`supervisor_exhausted`、`pending_supervisor`（`bh-batch-runner/index.mjs:116,308-312,482`），设计文档未同步（**待确认**是否收回）。
- **并发**：`globalMaxRunning=2` + 同题互斥 + 同 job 可选闸门（CON:176、332-346）。人工 IDE 会话**不在**互斥内，只靠「错开时段」的产品假设（CON:346）——是假设，不是保障。
- **单调度进程不是洁癖**：第二个进程拿不到托管 OpenCode 的进程内状态，会落到 `runner.yaml` 陈旧 URL 上，表现为 `404 / prompt_not_in_session`（`control/batch/README.md:47-49`）；多进程还会重复 spawn 托管实例（OC:31-33）。
- **只用心跳回收**：不搞第二套冷启动对账；scheduler 重启后首个 tick 同样巡检（CON:371-386）。代价是最坏要等一个 `heartbeatStaleMs`（默认 120s）才判死。
- **完成两层**：无监看 = 询问 + 解析 JSON（`opencode.mjs:1264-1303`）；开监看 = 融融代答/验收，`verified` 即 success，`needs_user` 即停，轮次用尽 `supervisor_exhausted`（`:1416-1444`）；两条路都以 `completionVerified` 收口（`:1512-1517`）。

## 5) 权限与失败姿态

**fail-closed（宁可停，不可猜）**

| 场景 | 行为 | 证据 |
|---|---|---|
| LoadResult 有 `errors[]` | 不启 Runner，run=error | CON:315 |
| `packId` 在 `disabled_packs` | 创建/运行拒绝 | CON:314 |
| 题绑定与注册 output 不一致 | 明确上下文错误，**不回退**全局/最新题 | TO:13 |
| 工人 Agent 再开 `task` | 直接 throw | `bh-dev-runtime/create-runtime.js:347-363` |
| 第二次权限拒绝指纹 | 停止重试、标记失败 | `opencode.mjs:1013-1022` |
| 迁移回读校验失败 | 不写旧文件，返回 `ok:false` | JS:140 |
| 读路径 | 不得产生写副作用 | JS:88、203 |

**fail-open（可用性优先，但留痕）**

| 场景 | 行为 | 证据 |
|---|---|---|
| token 观测 | fail-open 熔断，不阻塞主流程 | CUR:180 |
| 托管 OpenCode 崩溃 | 限频自愈：冷却 30s + 互斥 + 归属守卫 | OC:24-33 |
| 产物错放/契约缺失 | 记 `native_hint`、不阻断续跑与开发 | CUR:10、TO:40 |
| 跑批收尾缺契约 | 自动补最小契约，`system_ids` 留空待核对 | CUR:171 |
| 健康检查降级 | 仍返回 200，页面自行降级 | CON:600 |

**最该被记住的一条**：产物根只是**输出上下文协议，不是文件系统沙箱**（TO:32）；不重写工具参数、不拦截写入（TO:28）。所以「产物落 Pack output」是**约定 + 事后对账**，不是运行时保证——这是 BH 最诚实、也最容易被误读的设计。

**权限拒绝**：明确拒绝 ≠ 模型犯错。给一次替代方式提示（不许提权、不许改安全策略），第二次直接失败（CUR:137）。理由：拒绝是环境事实，重试只会把失败原因埋进日志。

**工人禁递归**：Worker 只回短结论，不得 `task` 再分包（`create-runtime.js:355-361`）。批跑侧方向相反：会话里根本不注册「创建作业」类工具（`create-runtime.js:112,338` 只注册 continuation stop），`BH_BATCH_RUN=1` 作为标记注入（`bh-batch-runner/index.mjs:152`）——**在 `blend-heart/` 运行时代码里未见消费方，属半落地，待确认**（全仓只在上述 spawn 点出现）。

## 6) 明确不做的事（克制清单）

1. **不做第二套主循环/第二个 AIAgent**：宿主只适配，不重写（ARCH:448、801-813）。
2. **不做全局默认 Pack，也不做 union 挂载 + 权限询问**：显式优于隐式（AP:12-13）。
3. **不让调度器懂 Pack 语义**：不读 `agent_status.json`、不做 `requireApproved`、不要 `batch-entries.yaml`（CON:520、524、567-570）；阶段纪律留在 prompt/runtime。
4. **不做运行时写沙箱**：只注入输出目录上下文，不拦写入（TO:28、32）。
5. **不让读路径顺手写、不提供自动迁移入口**：宁可靠用户显式动作 + 备份（JS:145-160）。

（同类克制还有：只收 5 段分钟级 cron、v1 不支持 script 作业与多题 cron，CON:151-152、244、397。合并理由：**把「聪明」从运行时挪回契约；能靠约定 + 审计解决的，不进代码路径。**）

## 7) 已知痛点（按代价从大到小）

1. **单调度/单写者 = 单点**：重启窗口内的 run 会被 `orphan_failed` 回收（CON:371-386）；无 HA、无跨机。
2. **软完成的天花板**：只能「问到它说做完」；弱模型靠 forceComplete 与确定性兜底；`maxAsks` 用尽即 `incomplete`（`opencode.mjs:1441-1445`）。
3. **文件状态 + 整文件重写**：工作树长期脏、并发写易丢（JS:18-20）；`runs-index.json` 会留陈旧 running 条目（JS:156-160）。
4. **交接单槽竞态**：锁边界错了就串 Pack（AP:24-26、64-67）。
5. **产物根是软协议**：错放、原生路径、shell 旁路都可能绕过；账本要人或技能主动登记（TO:32、40-46）。
6. **文档真源漂移**：`task-frontmatter.md:39,50` 仍写 `active_pack`，与 CUR:46 冲突；同一归属谓词曾在三处复刻（JS:19）。文件真源的代价就是「改完要记得全改」。
7. **托管外部运行时的补丁复杂度**：本机 opencode 实例存活仅数分钟，自愈要冷却/互斥/归属三件套（OC:24-33、50-56）。
8. **机器级用户目录的隐含假设**：用户 store 走 `os.homedir()`，换 Windows 账户运行就「看不到自己的任务」（JS:170）。
9. **吞吐**：同题串行 + 全局 2 并发是硬上限；人工与批跑不互斥只是假设（CON:346）。
10. **历史层积**：`_mount.active_pack` shim、退役目录禁令（CUR:66）、187 行决策时间线——「只许向下」保住了结构，没保住命名与文档整洁。
