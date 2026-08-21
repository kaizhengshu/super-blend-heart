# 怎么接住

先总后分。总说一刀切在哪、五个缺口各用哪一刀；再分白天怎么装上方法、晚上怎么续与别人怎么看见、新东西往哪挂。Pack 是可替换的方法包；稳住的是登记、四槽和一份装载结果。函数名集中在文末对照表。每节交代：接哪个缺口、怎么做、考虑过什么没用、落在哪。

## 总体怎么切

底座押装载环境。开题选中的 Pack 只是一块方法包。环境负责四槽技能、文档地图合并、按 Pack 分开的产物根、入口 Agent，以及白天和夜间两条互不改写的装载口。Pack 负责阶段、提示词、往 `skills/pack/<id>/` 投影哪些技能。

同一 session 不换 Pack。要换就新开会话。加一套：登记 + `packs/<id>/`。禁用：`disabled_packs`。生产环境固定三个宿主插件，顺序不能乱。横切能力走清单 default，再按当前方法包覆盖。第二刀是定时调度，和白天 IDE 拆开；装载走独立出口，不改 `active_pack`。

```mermaid
flowchart TD
  env[装载环境：登记册 四槽 三插件] --> pick[开题插入一个 Pack]
  pick --> loaded[算出一份装载结果]
  loaded --> dayWork[白天按该方法做]
  dayWork --> ledger[进度写入题目录账本]
  ledger --> night{晚上要接着干?}
  night -->|Pack 续跑或提示词任务| sched[调度器独立会话]
  sched --> idle{执行空闲}
  idle -->|关融融| l1[完成问询]
  idle -->|开融融| l2[融融盯场]
  l1 --> hist[写跑史]
  l2 --> hist
  hist --> console[控制台给人看]
  loaded --> caps[平台能力按当前 Pack 挂]
  caps --> dayWork
```

现有开题选项来自 `registry/packs.yaml`，可增删：

| 回 | Pack | 适用 |
|----|------|------|
| 0 | chat | 一两处、当场能改完 |
| 1 | bh-dev-assist（默认） | 跨系统、要交接、要可验收 |
| 2 | bmad | 完整需求/架构材料 |
| 3 | superpowers | 方案未定，先想清楚再写码 |

五个缺口各用哪一刀接：

| 缺口 | 对策落点 |
|------|----------|
| 方法还会换 | 登记册 + Pack 内容层；宿主只读一份装载结果；不加第四插件 |
| 晚上机位空着 | 调度独立会话；`resolveBatchLoadResult` 不改白天 `active_pack`；监督二选一 |
| 能力不该做成第四个插件 | `system-capabilities` 清单 + Pack 覆盖；接线进 `bh-dev-runtime` |
| 进度别人看不见 | 题目录账本为真源；控制台读磁盘，不另造真相 |
| 常用活每次重填 | 系统/自定义模板 → 作业实例 → 跑史；模板不能直接「立即执行」 |

## 白天：Pack 当插件插进去

接的是「方法还会换」。BMAD、Superpowers、日常开发助手，技能树、文档入口、产物目录都不一样。如果插件自己拼路径，每换一套方法就要改宿主配置，底座就会跟某一套方法长在一起。

要稳住的是装载环境：同一套登记、四槽、一份装载结果。Pack 只是插进去的方法包，可以加、可以禁、可以换。登记和正文分开：登记是插座，正文是插头里的方法。

- 登记层：`registry/packs.yaml`。开题显示的名字、入口 Agent 或入口技能、产物根、挂哪些 Pack 技能、开题编号 `route_id`。加一套方法 = 多登记一条，不是多一个宿主插件。
- 内容层：`packs/<id>/`。阶段怎么走、派谁干、选完后口播什么、该 Pack 的文档索引和系统提示。

白天装载只走一个出口：人选完要插的方法包，插件把选择写进 `control/pack-load.yaml` 的 `active_pack`，再调用 `resolveLoadResult()`，把技能路径、权限、Agent、产物根交给 OpenCode。插件不许自己拼技能路径。宿主只读这份结果，不读 Pack 名字当身份。

考虑过让每套方法自带一套宿主配置。代价是换方法等于换发行版，放弃。

```mermaid
flowchart TD
  start["/bh-start-topic 或 @bh-welcome"] --> kind{新题还是续跑}
  kind -->|续跑 c| exist[已有题自带 Pack]
  kind -->|新题| socket[装载环境读 packs.yaml]
  socket --> pack{插哪一个方法包}
  pack -->|现有 0-3 或新登记的| write[写入 active_pack]
  exist --> write
  write --> reload[reload 会话]
  reload --> resolve[resolveLoadResult]
  resolve --> host[宿主只读这份结果]
```

现有开题 0–3 只是当前插着的四块。换默认、加第五套、禁掉某一套，都改登记册和内容层，不改三插件列表。

技能四槽什么时候进会话：

| 槽 | 目录 | 何时挂 |
|----|------|--------|
| global | `skills/global/` | 开题即挂，每会话都在 |
| pack | `skills/pack/<id>/` | 选定对应 Pack 后投影 |
| hourly | `skills/hourly/` | 默认不自动加载；`pack_common_skills` 可常挂（如更新账本） |
| local | `skills/local/user/` | 仅本机，不要提交 |

文档地图是另一层定制：全局 `registry/doc-index.yaml` 与 `packs/<id>/doc-index.yaml` 合并。Agent 按场景去读约定、地图和流程，而不是把所有文档一次性塞进上下文。

夜间跑批禁止走这条白天通道。作业自带 `packId` 或 `skillPaths`，由 `resolveBatchLoadResult()` 计算。禁止为了跑一条夜间任务去改 `pack-load.yaml`。考虑过夜间复用白天装载口并改写 `active_pack`，会污染第二天 IDE，拒绝。

```mermaid
flowchart TD
  who{谁在跑} -->|白天 IDE| day[读 pack-load.yaml]
  who -->|定时或立即执行| night[读这一条作业]
  day --> r1[resolveLoadResult]
  night --> r2[resolveBatchLoadResult]
  r2 --> dirty{要不要改 active_pack}
  dirty -->|是| fail[拒绝：会污染白天]
  dirty -->|否| ok[独立会话干活]
  r1 --> session[当前 IDE 会话]
```

卡住的几条：

- `disabled_packs` 里的 Pack 不能出现在开题选项，作业指定它会创建/运行失败。这是拔掉某一块，不是拆环境。
- 开题未选 Pack 时只挂 common（加本机 local），技能默认 deny。环境在，方法包还没插。
- welcome / 导引 Agent 不灌 Pack 的 system 提示，避免开题口播被方法论文案淹没。
- 同一 session 中途改 `active_pack` 不算切换成功，必须新开 session。插拔发生在开题，不在对话中途热换。

上游正文放 `vendor/` 只读镜像，经 pack/hourly 投影后才能用；直接改 vendor 会在升级时被盖掉。换方法 = 换投影和登记，不是换 IDE 发行版。

## 白天：三个插件不能动

接的是「能力不该做成第四个插件」，也支撑「方法还会换」时骨架不动。开题、挂技能、横切能力如果散落在十个插件里，加载顺序会变成玄学。某 Pack 独有的开工门禁如果做成第四个插件，列表又会随方法膨胀。

`.opencode/opencode.json` 只挂三个，顺序固定，和 `HOST_PLUGINS` 一致：

```text
① bh-pack-skills     挂载 skills / 权限 / Pack 系统提示（文档索引 + nudge）
        ↓
② bh-session-welcome 开题选 Pack · 写 active_pack · 切入口 Agent
        ↓
③ bh-dev-runtime     接线共用能力；仅 bh-dev-assist 另开开发门禁工具
```

① 在 OpenCode `config` 时机注入 `skills.paths`。已选 Pack 时写入 `input.system`：`[bh-doc-index]` → `[bh-system-nudge]` → `[bh-pack-system]`。

② 提供 `/bh-start-topic`、`bh_choose_route`、续跑已有题。写盘只动 `pack-load.yaml`，不改宿主 skills 列表。

③ 按平台 effective 挂邻近 AGENTS、压缩保全、弱催办。`bh_runtime_start_work` 这类开工工具只在 `active_pack === bh-dev-assist` 时出现。

考虑过按 Pack 热插拔插件列表。加载顺序和权限面会失控，放弃。后续新增横切能力，优先进能力清单和 ③ 的接线。Pack 独有流程放 `packs/<id>/` 和提示词，不要开新插件入口。

```mermaid
flowchart TD
  boot[会话启动] --> p1[bh-pack-skills]
  p1 --> chosen{已选 Pack?}
  chosen -->|否| common[只挂 common 技能 deny]
  chosen -->|是| paths[注入该 Pack 的 paths 与 system]
  common --> p2[bh-session-welcome]
  paths --> p2
  p2 --> p3[bh-dev-runtime]
  p3 --> cap{Pack 是否挂某项平台能力}
  cap -->|是| mount[挂对应 hook 或工具]
  cap -->|否| skip[不挂]
  p3 --> assist{是 bh-dev-assist?}
  assist -->|是| gate[装配开工门禁工具]
  assist -->|否| nogate[不装配]
```

三个插件是装载环境的契约。业务团队不能在控制台里勾掉其中一个。能勾的是插哪一个 Pack、以及能力开关。这个不对称是故意的：环境稳定，方法包可替换。

## 白天：横切能力按清单开关

接的是「能力不该做成第四个插件」。就近规范、压缩保全、弱催办是横切的。写死插件则无法按 Pack 关闭；写进某一个 Pack 则切走就丢。

两层文件，外加本机参数目录：

1. 挂不挂：`registry/system-capabilities.yaml` 的 default，被 `packs/<id>/system-capabilities.yaml` 覆盖。
2. 怎么跑：`control/continuation/`、`control/compaction-preserve/`。弱催办还要看本机总开关。

解析在 `bh-platform-lib.js`，结果放进装载结果的 `platform.effective`。缺 Pack 文件时默认 `use_defaults`。Pack 写出未知能力 id 则 fail，防止随手造开关。

控制台「平台能力」改的是全局 default 和参数。「工作方式 → 能力详情」改的是该 Pack 挂不挂。两处都改完，新开 session 才生效。

当前四套官方 Pack：日常开发 / BMAD / Superpowers 开就近 AGENTS 和压缩保全，弱催办默认关；闲聊三项全关。

```mermaid
flowchart TD
  need{要改哪一类}
  need -->|所有 Pack 的底线| reg[改 registry 清单 default]
  need -->|只有这一套方法| packYaml[改该 Pack 的 system-capabilities]
  need -->|催办间隔、压缩策略| ctrl[改 control 下参数]
  need -->|从宿主卸掉插件| stop[不要改 opencode.json 插件列表]
  packYaml --> merge[default 与 Pack 覆盖合并]
  reg --> merge
  merge --> effective[platform.effective]
  ctrl --> runtime[运行时读参数]
  effective --> runtime
```

弱催办「挂上即运行」。所以默认全关，避免闲聊会话被自动推着走。要开，去该 Pack 的能力详情打开，并确认本机 continuation 总开关。

## 晚上：调度和续跑

接的是「晚上机位空着」。人在控制台点「立即执行」或 cron 到点，需要有人真正去跑，并且留下可查的历史。如果控制台自己写跑史，列表可以造假。如果调度器去改作业定义，点菜和后厨就分不清了。夜间装载还不能碰白天的 Pack。谁写什么：

| 进程 | 职责 | 可写 |
|------|------|------|
| bh-console-api | 薄 BFF，托管控制台前端 | `jobs.yaml`、自定义模板、入队 `trigger-queue/` |
| bh-scheduler | 默认 60 秒一轮，过闸门、回收心跳 | `runs/`、消费 trigger-queue |
| bh-batch-runner | 调 OpenCode 执行 | 该次 run 的日志、心跳 |
| OpenCode | Agent 会话 | 题目产物目录 |

Runner 进程带环境变量 `BH_BATCH_RUN=1`，插件侧禁用「创建作业」一类工具，避免夜间 Agent 给自己再开一条任务形成递归。

```mermaid
flowchart TD
  click[你点立即执行或 cron 到期] --> api[console-api]
  api --> queue[写入队或改 jobs.yaml]
  queue --> tick[scheduler 下一轮 tick]
  tick --> gates{过闸门?}
  gates -->|否| skip[写 skipped_* 跑史 不投递]
  gates -->|是| run[原子写入 running]
  run --> runner[Runner 新会话执行]
  runner --> hb[定时写心跳]
  runner --> done[终态 success 或 error]
  tick --> stale{running 且心跳过期}
  stale -->|是| orphan[标 orphan_failed 释放占用]
```

## 晚上：谁能并行、谁必须互斥

`control/batch/scheduler.yaml` 默认 `globalMaxRunning: 2`。题目占用只看 `runs/*.json` 里 `status=running`。

```mermaid
flowchart TD
  trig[一次触发] --> en{job.enabled?}
  en -->|否| stop409[立即跑返回 409]
  en -->|是| glob{全局 running 是否小于上限}
  glob -->|否| busy{onGlobalBusy}
  busy -->|queue| wait[进 trigger-queue]
  busy -->|skip| s1[skipped_global_busy]
  glob -->|是| jobc{同 job running 是否达到 maxConcurrent}
  jobc -->|是| s2[skipped_overlap]
  jobc -->|否| topic{本 run 有 topicId 且该题已有 running?}
  topic -->|是| s3[skipped_topic_busy]
  topic -->|否| start[写入 running 并启动 Runner]
```

含义：

- 不同题目可以并行，受全局上限约束。
- 同一道题不会有两个批跑同时跑。
- 人工 IDE 会话不参与这层互斥（产品假设批跑和白天错开）。
- 每道题最多一条 `continue: true` 的 Pack 作业。再配一条会 422 `topic_already_enrolled`。
- 续跑失败不要改作业 prompt 碰运气。改账本的「接下来做什么」，再跑同一条作业。
- `maxRetries` 默认 3，只作用于同一次触发里的失败重试，不是无限续命。

心跳：Runner 约 30 秒写一次 `lastHeartbeatAt`。超过约 120 秒无心跳，scheduler 标 `orphan_failed`，占用释放。scheduler 重启不另做对账，第一次 tick 同样扫心跳。这和「跑太久但还活着」的 timeout 是两件事。

装载判断：

```mermaid
flowchart TD
  kind{作业类型}
  kind -->|Pack 任务 workflow| pid{有 packId?}
  pid -->|否| err1[拒绝]
  pid -->|是| dis{在 disabled_packs?}
  dis -->|是| err2[拒绝]
  dis -->|否| batch1[resolveBatchLoadResult]
  kind -->|提示词任务 prompt| packNull{packId 必须为空}
  packNull -->|有值| err3[拒绝]
  packNull -->|空| paths{skillPaths 前缀合法且有 SKILL.md?}
  paths -->|否| err4[保存或运行失败]
  paths -->|是| batch2[resolveBatchLoadResult]
  batch1 --> errors{装载 errors 非空?}
  batch2 --> errors
  errors -->|是| noRun[不启 Runner run=error]
  errors -->|否| go[执行]
```

提示词任务的路径只允许 `skills/global/`、`skills/hourly/`、`skills/local/`、`skills/pack/`。

点执行只入队，不在 API 进程里跑模型。控制台挂了，已经 running 的跑次仍由 scheduler 和 Runner 收尾（心跳过期才会回收）。代价是本机要同时有 API 和 scheduler 两个进程。

## 晚上：夜间谁来盯

接的是「晚上机位空着」里没人回消息那一段。定时跑完，执行 Agent 可能停在提问、报完成但产物没有、或要做危险操作。把监工写进执行 Agent 自己的提示词，等于既当运动员又当裁判，放弃。

作业上「融融监看」是开关。开：空闲后走融融，Runner 不再发 L1 完成问询。关：只用问询提示词。空闲多久才进入监督，在「定时任务 → 融融监看」配置。

**提示词监督（关融融）**

执行空闲后，把用户可改的问询说明，拼上固定的 JSON 格式，发给执行 Agent。对方必须回：

```json
{
  "batch_completion": {
    "completed": true,
    "summary": "完成了什么",
    "artifacts": ["相对路径"],
    "blocked_reason": null,
    "open_question": null
  }
}
```

`completed: true` 才算 L1 明确完成。开场欢迎口播不能当成完成。未完成则继续或按阻塞字段处理。这条路径不调用融融，`supervisorVerified` 为空。

**融融监督（开融融）**

空闲后把执行 Agent 最新回复交给融融（`batch_supervisor`）。用户可改「遇到问题时怎么办」；JSON 字段和任务占位由系统拼接，不能在控制台里改掉格式。融融只许回一个 action：

| action | 意思 | 接下来 |
|--------|------|--------|
| answer | 执行 Agent 在问 | 把 message 当代答发回去，继续干活 |
| confirm | 像做完了但还缺 | 指出缺哪一项，再给执行侧确认 |
| verified | 正文都齐了 | 本轮可收，可按作业策略关 job |
| needs_user | 红线（清空目录、批量删、发版等） | 停，对话留痕等人 |

轮次超过 `maxRounds`（功能配置里，默认 5）→ `supervisor_exhausted`。功能配置被关掉 → `needs_user`。

```mermaid
flowchart TD
  idle[执行会话空闲] --> sw{本作业开了融融监看?}
  sw -->|否| ask[发完成问询提示词]
  ask --> json{解析到 batch_completion?}
  json -->|否| wait[未完成或重问]
  json -->|completed true| l1ok[L1 完成 写跑史]
  json -->|completed false| more[按 summary 继续或记阻塞]
  sw -->|是| rr[融融读最新回复]
  rr --> cap{轮次是否用尽}
  cap -->|是| exh[supervisor_exhausted]
  cap -->|否| act{action}
  act -->|answer| reply[代答执行 Agent]
  reply --> idle
  act -->|confirm| gap[指出缺口再问]
  gap --> idle
  act -->|verified| l2ok[L2 通过 写报告]
  act -->|needs_user| human[暂停等人]
```

融融助手页和融融监看页不是同一件事。助手用来问底座怎么用、某题 next 是什么。监看协议在「定时任务 → 融融监看」，按作业开关生效。闲聊问法进错页，夜间不会自动盯场。

默认盯场顺序（用户段，可改）：要清空目录或批量删 → `needs_user`；在问你 → `answer`；像做完了但正文还缺 → `confirm`；正文都齐 → `verified`；其它 → `confirm`。吃不准就给可立刻执行的默认，不要反问用户。

关融融更便宜，适合「做完说一声就行」的短任务。开融融能代答、能拦红线，但多一轮模型调用，而且必须等 L2 `verified` 才能按「成功后关作业」收口。不要两套同时开：实现上开融融就会跳过 L1 问询。监督不是实时旁路，要等执行空闲后才介入——这是产品边界，不是漏做。

## 固化：模板、作业、跑史

接的是「常用活每次重填」。常用活每次从零填表，团队口径会漂。但模板如果直接能「立即执行」，样板和实例又分不清，所以模板不能点立即执行。

底座只读模板现在三条：Code Review（提示词任务，挂 superpowers 的 CR 技能）、单元测试（Pack 任务）、续跑推进（Pack 任务，`continue: true`）。自定义模板字段与新建作业对齐，仍然不含研发Id。

```mermaid
flowchart TD
  want{要固化还是要跑}
  want -->|固化常用口径| tpl[建或改模板]
  want -->|现在跑| src{从哪来}
  src -->|系统或自定义模板| create[点创建 进入编辑页]
  src -->|空白| new[新建定时任务]
  src -->|题目详情加入定时| enroll[带上研发Id 续跑]
  create --> edit[填何时跑 是否绑题]
  new --> edit
  enroll --> edit
  edit --> kind{Pack 任务还是提示词任务}
  kind -->|Pack 且填了研发Id| cont[续跑 Pack 随题只读]
  kind -->|Pack 且研发Id 空| fresh[新 Pack 任务不绑题]
  kind -->|提示词| prompt[packId 空 填 skillPaths]
  cont --> save[写入 jobs.yaml]
  fresh --> save
  prompt --> save
  save --> run[启用或立即执行]
  run --> hist[一条触发一条 Run]
```

续跑类 workflow 必须配合研发Id。cron 会读 `topic-progress.md` 按 next 推进。一次性任务默认成功后关闭；续跑成功后默认仍待跑。显式打开「成功后关闭」时，若开了监看，必须等融融 `verified`。

会话模式：默认每次新建，不带 IDE 闲聊。绑定 Session 是作业自己的会话 id，不是白天正在用的那一个。

## 看见：进度写在账本里

接的是「进度别人看不见」，也支撑夜间续跑。聊天会被压缩，人也会换窗口。续跑只认题目录里的文件。

| 文件 | 角色 |
|------|------|
| `task-topic.md` | 契约：题名、Pack、系统 ID。没有它不认题 |
| `topic-progress.md` | 账本：summary / next / native_hint |
| spec / plan 等 | Pack 产出。native_hint 只指向这些文件，让续跑按需去读 |

控制台研发任务详情左侧树就是这个目录。失败后续跑优先改 next，不要新开一条续跑作业抢同一题。

日常开发默认 Pack 还有人的门禁：计划和规格都要点头，才执行 `/bh-dev-assist-start-work`。一工一系统，工人禁止再开子任务树。这条阶段真源在 `packs/bh-dev-assist/workflow-outline.md`。

```mermaid
flowchart LR
  align[对齐要干什么] --> spec[澄清与规格]
  spec --> plan[薄计划]
  plan --> human{人批准计划和规格?}
  human -->|否| spec
  human -->|是| work[start-work]
  work --> verify[对照规格验收]
  verify --> done[收口 停自动续跑]
```

## 看见：控制台对上磁盘

接的是「进度别人看不见」。控制台是观测面加操作入口，不另造一套真相。点击步骤见[附录：控制台怎么点](#g6)。

| 页 | 作用 |
|----|------|
| 融融助手 | 问底座用法、开题和跑批状态。不在这里改业务代码，也不在这里配监看协议 |
| 研发任务 | 看题目列表与账本；顶栏加入定时、看本题跑史 |
| 任务模板 | 复制常用口径；不能点立即执行 |
| 我的任务 | 作业实例：启停、立即执行、编 Pack 或提示词任务 |
| 执行历史 | 一次触发一条 Run；看日志、融融报告、双 AI 对话 |
| 融融监看 | 改盯场说明、轮次、空闲多久发问询；选「她盯」还是「只用问询」的全局文案 |
| 工作方式 Pack | 只读预览登记层和内容层；切 Pack 请去开题，不要在本页改 yaml 当运行时开关 |
| 加载配置 | 看当前 `active_pack`（只读）；勾 `disabled_packs`、本机 local skills |
| Skills | 按四槽浏览 SKILL.md 摘要；抄路径到提示词任务 |
| 平台能力 | 改横切能力的平台 default 和参数 |
| 系统仓库 | 展示本机 `project_map.md`：系统 ID ↔ 路径。路径勿提交 |
| 健康检查 | 跑 `bh-doctor`，只诊断不在页面里自动修复 |
| 帮助 | 术语、三条常用路径、架构图 |

```mermaid
flowchart TD
  today{今天要干什么}
  today -->|改进度| t[研发任务改账本]
  today -->|配夜间或马上跑| j[加入定时或我的任务]
  today -->|上次失败了| r[执行历史看报告再改 next]
  today -->|问底座怎么用| a[融融助手]
  today -->|禁某套开题方法| load[加载配置 disabled_packs]
  today -->|改盯场口径| sup[融融监看]
```

顶栏绿灯表示 OpenCode 已连。融融对话和定时跑批共用这一条链接。未连接时不要指望夜间监工或立即执行走实模型。

## 新东西往哪挂

维护时用这张表，避免把方法写进规范、把路径提交进仓库。加一整套工作方式：当插件登记。加横切：先清单再接线。默认不要第四个生产插件。

```mermaid
flowchart TD
  x{要加的是什么}
  x -->|一整套工作方式| p[当插件登记：packs.yaml 加 packs/id]
  x -->|可复用技能| s{何时进会话}
  s -->|每题都要| g[skills/global]
  s -->|某 Pack 才要| pk[skills/pack/id]
  s -->|按需| h[skills/hourly]
  s -->|本机试验| loc[skills/local/user]
  x -->|横切能力| cap[先登记 system-capabilities 再 Pack 覆盖]
  x -->|夜间要跑的活| job[模板或 jobs.yaml]
  x -->|业务仓路径| map[只写 project_map 勿提交]
  x -->|题目进度| prog[题目录 topic-progress]
  x -->|第四个生产插件| no[默认不要 先问能否进 ③ 或 Pack 正文]
```

改完跑 `node tools/bh-doctor/index.mjs`。对照代码：

| 主题 | 主要落点 |
|------|----------|
| 白天装载 | `.opencode/lib/bh-load-result-lib.js` |
| 夜间装载 | `resolveBatchLoadResult`（同装载库，批跑上下文） |
| 三插件 | `.opencode/plugins/README.md` |
| 平台 effective | `.opencode/lib/bh-platform-lib.js` |
| 闸门与跑史 | `.opencode/lib/bh-batch-scheduler-lib.js`、`bh-batch-runs-lib.js` |
| L1 问询 | `tools/bh-batch-runner/opencode-completion-lib.mjs` |
| 融融盯场 | `.opencode/lib/bh-agent-lib.js`、`bh-supervisor-prompt-lib.js` |
| 产品快照 | `design-blend-heart/CURRENT.md` |
