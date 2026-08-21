# 本机走一遍

每条路径开头写清用来证明什么。跨仓案例末尾留一张小回扣表作预告；终章[接住了没有](#g6)再做总回扣。控制台逐步点击放附录，不打断论证。工作区打开 `blend-heart/`。仓库里还有 `docs/howto/上手.md`、`开题与续跑.md`、`工作流-bh-dev-assist.md`。

## 先开机

用来证明：装载环境与观测面可以在本机同时拉起，且跑批不共用白天 TUI 进程。

日常一个动作：双击 `start-bh-web.bat`（Windows），启动控制台网页并打开浏览器 `http://127.0.0.1:8787`（模拟模式，不连接 OpenCode）。

单独排障：`node tools/bh-console-api/index.mjs --port 8787`，另开 `cd bh-web && npm run dev`。

浏览器顶栏应显示「OpenCode 已连接」。当前终端给人打 `/bh-start-topic`。未连接时不要点立即执行指望实模型。健康检查：`GET http://127.0.0.1:8787/api/v1/health`。

| 现象 | 处理 |
|------|------|
| EADDRINUSE 8787 | 已有一份 API。脚本会跳过再起 |
| 打开 8787 没有界面 | 还没有 dist。不要加 `-SkipBuild`，或用 `-Dev` |
| 顶栏未连接 | 不要用 `-Stub` |
| 未找到 opencode | 安装 CLI 并加入 PATH |
| 立即执行没动静 | API 窗口没起来，或 stub 只能写假日志 |
| 开题勾不到业务仓 | `project_map.md` 没填或系统 ID 与仓根 `AGENTS.md` 对不上 |

本机先有：

```text
cp config/project_map.example.md config/project_map.md
cp control/pack-load.yaml.example control/pack-load.yaml   # 若尚无
```

编辑路径列。系统用稳定 ID。目标仓根要有 `AGENTS.md`。可选：`node tools/bh-doctor/index.mjs`。

成功标准：顶栏已连接；当前终端能进入 OpenCode；控制台能打开。

## Pack 真能插入

用来证明：开题插入一块 Pack 后，宿主只认一份装载结果；同一 session 不换 Pack；跨仓走默认日常开发包。

宿主默认是普通 OpenCode（Build），不会一上来就建题。

### 开题

1. 新开 session。弹出 toast「融核启动」即可。
2. 打 `/bh-start-topic`（或 `@bh-welcome`）。出现「融核 · 基座待命」后再选。
3. 第一轮：继续已有任务，或 0 闲聊 / 1 日常开发（默认） / 2 BMAD / 3 Superpowers。
4. 续跑：第二轮只选最近题或手输 `task_id`。
5. 新开：第二轮勾系统、填题名。宿主建 `../design-docs/<pack>/<topic>/`。闲聊不建题档案。
6. 同一 session 里本题已经建立后再打 `/bh-start-topic` 会被拒绝。同一 session 不要换 Pack。

```mermaid
flowchart TD
  sess[新开 OpenCode 会话] --> cmd["/bh-start-topic"]
  cmd --> round1{第一轮}
  round1 -->|继续已有任务| pick[选最近题或手输 task_id]
  round1 -->|0 闲聊| chat[不建题 当场改]
  round1 -->|1 2 3 新题| round2[勾系统 填题名]
  pick --> work[按该题已有 Pack 接着干]
  round2 --> dir[建题目录]
  dir --> assist{是日常开发?}
  assist -->|是| plan[澄清 规格 薄计划]
  plan --> ok{人批准计划和规格?}
  ok -->|否| plan
  ok -->|是| start["/bh-dev-assist-start-work"]
  start --> sys[一工一系统往下做]
```

### 日常开发怎么走

选 `1` 之后走 `bh-dev-assist`。阶段真源：`packs/bh-dev-assist/workflow-outline.md`。

| 阶段 | 你做什么 | 命令 / 产物 |
|------|----------|-------------|
| 对齐 | 系统 ID、非目标、红线 | 未点头不改业务代码 |
| 澄清 / 规格 | `clarify.md`、`spec.md`、`specs/` | 规划侧给默认方案，你改 |
| 薄计划 | `plan.md` / `plans/` 可勾待办 | 不要只写 plan 就开工 |
| 批准 | 计划和规格都点头 | `bh-topic-gate.mjs --topic <题> --stage approve` |
| 开工 | `/bh-dev-assist-start-work` | 再 `--stage start` 可对照门禁 |
| 执行 | 一系统一工 | 工人不要再开子任务树 |
| 验收 / 收口 | 对照规格 | `/bh-handoff` |

跨仓选 1。一两处问答选 0。完整需求/架构选 2。方案未定选 3。

进度写在题目录，不写在聊天里：`task-topic.md` 是契约，`topic-progress.md` 是账本。换班或夜间续跑读 next。失败后续跑优先改 next。

| 命令 | 何时 |
|------|------|
| `/bh-start-topic` | 开始任务、选 Pack 或续跑 |
| `/bh-dev-assist-start-work` | 日常开发，人批准后开工 |
| `/bh-handoff` | 收口交接 |
| `/bh-start-work` | 其它 Pack 若提供了开工命令，以该 Pack 为准 |

手动建题：`node tools/topic/bh-topic-init.mjs --pack bh-dev-assist --topic <题名> --system-ids a,b`。结案前：`bh-topic-check.mjs --topic <题> --audit`。

Pack 换包：新开 session 再 `/bh-start-topic` 另选。不要在当前会话中途改 `active_pack` 指望技能树立刻变干净。diagram-design 是 hourly 技能，不是 Pack。

成功标准：能选出编号、建出题目录、账本文件出现在题目录；换 Pack 必须新开 session。

## 跨仓真能交接

用来证明：跨系统题目可以「白天说清楚并开工 → 进度进账本 → 控制台配续跑 → 失败改 next 再跑同一条作业」，而不改白天 `pack-load.yaml`。

夹具来自 `test-blend-heart/test-project/`：`mall-admin → mallgoods → mallstock`。后管改商品库存后，详情 `quantity` 必须与 mallstock 一致。同步失败要可见。非目标：促销、购物车、改端口、改字段名。

| 系统 ID | 角色 | 夹具路径（相对 blend-heart） |
|---------|------|------------------------------|
| mall-admin | 后管 SPA | `../test-blend-heart/test-project/mall-admin` |
| mallgoods | 商品主数据 | `../test-blend-heart/test-project/mallgoods` |
| mallstock | SKU 库存 | `../test-blend-heart/test-project/mallstock` |

```mermaid
flowchart LR
  admin[mall-admin 改库存] --> goods[mallgoods 写主数据]
  goods --> stock[mallstock 落 quantity]
  stock --> goods
  goods --> admin
```

开机：双击 `start-bh-web.bat`。确认 `project_map.md` 三行系统指向夹具仓，仓根有 `AGENTS.md`。

OpenCode 新开 session，`/bh-start-topic`，选 1，勾三仓，题名 `可售库存跨仓对齐`。把需求原话交给规划侧，走澄清 → 规格 → 薄计划。规格要分仓。人说「计划且规格都批了」之后 `/bh-dev-assist-start-work`。一工一系统。建议顺序：mallstock → mallgoods → mall-admin。

白天停之前写账本。`native_hint` 只指向本题 Pack 产出树。控制台「任务 Id」列才是续跑要填的研发Id。

详情顶栏「加入定时」：Pack 任务、研发Id、续跑打开、调度如 `0 4 * * *`、建议开融融、每次新建会话。同一题只能一条 `continue: true`。先立即执行。失败改 next，跑原 job。逐步点击见[附录](#g6)。

```mermaid
flowchart TD
  day[白天 OpenCode 说清楚并开工] --> ledger[写 topic-progress]
  ledger --> enroll[控制台加入定时]
  enroll --> run[立即执行或 cron]
  run --> idle{执行空闲}
  idle -->|开融融| rr[融融盯场]
  idle -->|关融融| l1[完成问询]
  rr --> ok{本轮可收?}
  l1 --> ok
  ok -->|失败或缺下一刀| edit[改 next 再跑同一 job]
  ok -->|待办做完| handoff["/bh-handoff 并停续跑"]
```

待办勾完后 `/bh-handoff`，关掉续跑作业。2026-08-18 实机「全流程演练0818」走过加入定时 → 立即执行 → Run success。

| 岔路 | 正确做法 |
|------|----------|
| 开题选 0 | 跨仓选 1 |
| 同一 session 再开题 | 新开 session |
| 续跑填题名 | 用任务 Id |
| 失败后新开一条续跑 | 改 next，跑原 job |
| 在融融助手里配监看 | 去融融监看页 + 作业开关 |
| 把盘符写进可提交文件 | 只写 `project_map.md` |

本案例怎么接住五个缺口（预告，总回扣见[接住了没有](#g6)）：

| 缺口 | 本案例里怎么接住 |
|------|------------------|
| 方法还会换 | 开题选 1 插入日常开发包；换 BMAD/Superpowers 应新开 session 另选，不改三插件 |
| 晚上机位空着 | 加入定时 + 立即执行；独立会话；可开融融盯场 |
| 能力不该做成第四个插件 | 全程未往 `opencode.json` 加插件 |
| 进度别人看不见 | 账本在题目录；控制台能搜到题、改 next、看 Run |
| 常用活每次重填 | 「加入定时」从续跑模板口径落到 `jobs.yaml` 实例 |

成功标准：控制台能搜到题、能改账本、能对同一条作业立即执行并在执行历史看到 Run。

## 加方法不必换骨架

用来证明：加第五套方法或横切能力，走登记与清单，不换三插件骨架。

给改 blend-heart 本身的人。控制台「设置」是预览和本机开关。Pack 正文、技能、能力清单在仓库里改完提交。改完：`node tools/bh-doctor/index.mjs`。

```mermaid
flowchart TD
  x{要加什么}
  x -->|一整套工作方式| pack[新方法包当插件登记]
  x -->|可复用步骤| skill{何时进会话}
  skill -->|每题都要| g[skills/global]
  skill -->|某 Pack 才要| pk[skills/pack/id]
  skill -->|按需调用| h[skills/hourly]
  skill -->|本机试验| loc[skills/local/user]
  x -->|横切能力| cap[清单 + Pack 覆盖 + create-runtime]
  x -->|只改当前装了谁| load[pack-load 或开题]
  x -->|第四个生产插件| no[默认不要]
```

新 Pack：复制 `packs/_template`，写入 `registry/packs.yaml`，薄 Agent 只写角色和硬门。不要加第四个宿主插件。开题即可见。验证 `test-resolve-mount.mjs`，新开 session 选新编号。

Skill 四槽：global / pack / hourly / local。hourly 至少要有 `SKILL.md`。提示词任务路径前缀只允许四槽。

`pack-load.yaml`：`active_pack` 由开题写入，控制台只读；`disabled_packs` 可勾；夜间作业走作业上的 packId，禁止为试跑改白天选择。

加横切能力：先登记清单，各 Pack 显式 true/false，再在 `create-runtime.js` 按 `platform.effective.<id>` 接线。不要往 `opencode.json` 加第四个生产插件。

升级：`vendor/` 只读。协议先落 `design-blend-heart/specs/`。

成功标准：新 Pack 出现在开题编号；`bh-doctor` 通过；生产插件列表仍是三个。

---

# 接住了没有

## 五个缺口对照

| 缺口 | 结论 | 说明 |
|------|------|------|
| 方法还会换 | 接住 | 登记 + 投影；官方四套只是当前插头 |
| 晚上机位空着 | 部分接住 | 调度与监督可用；须本机 API/scheduler 在，且等执行空闲后才盯场 |
| 能力不该做成第四个插件 | 接住 | 清单覆盖 + runtime 接线；纪律靠人遵守 |
| 进度别人看不见 | 接住 | 账本 + 控制台对磁盘；人仍须写好 next |
| 常用活每次重填 | 接住 | 模板 → 作业 → 跑史；模板不能直接执行 |

已知局限：

- 人在 TUI 打 `/bh-start-topic` 才有开题向导；HTTP 打斜杠弹不出 question。
- 监督不是实时旁路，空闲后才介入；开融融跳过 L1，两套不要指望同时开。
- 人工 IDE 会话不参与批跑互斥；产品假设白天与夜间错开。
- 上游 `vendor/` 升级会盖掉直接改动；方法正文应经投影使用。

## 结论

blend-heart 要稳住的是装载环境。Pack 是可替换的方法包，官方四套只是当前插着的四块。三插件骨架不随方法膨胀。横切能力走清单覆盖。调度与白天 IDE 拆开，账本是续跑真源，控制台对上磁盘。

实践上，一键脚本拉起控制台和 TUI；开题、批准、开工在 OpenCode；续跑在控制台配同一条作业。夹具三仓可以把「说清楚 → 写账本 → 立即执行」走完。

换方法改登记，不换底座。

## 附录：控制台怎么点

地址 http://127.0.0.1:8787 。顶栏要「OpenCode 已连接」。截图来自示例题「全流程演练0818」。

日常三件事：改进度（研发任务改账本）；配定时或立即跑（详情「加入定时」）；失败后再跑（改 next，同一条作业立即执行）。

| 你想 | 打开 |
|------|------|
| 问底座怎么用 | 融融助手 |
| 看题、改账本 | 研发任务 |
| 复制常用口径 | 任务模板 |
| 启停、立即执行 | 我的任务 |
| 看这一次跑得怎样 | 执行历史 |
| 改夜间盯场口径 | 融融监看 |
| 看当前装了哪套方法 | 加载配置 |

### 改账本

默认首页。搜索题名或任务 Id。加入定时在详情顶栏。开题在 OpenCode。

![图 1  研发任务列表：进展、下一步、定时续跑状态同屏。](/assets/01-topics.png)

1. 点进一道题。确认契约和账本都在。
2. summary 写成当前阶段一句话。next 写成下一刀。失败后续跑优先改 next。
3. native_hint 补 1–3 条续跑要读的路径，必须能在左侧 Pack 产出树里找到。
4. 夜间要接着干：顶栏「加入定时」。

![图 2  任务详情：账本与 Pack 产出分列；顶栏可加入定时。](/assets/02-topic-detail.png)

### 用模板

模板不含研发Id，也不能点立即执行。点「创建」只是预填编辑页。底座三条只读样板：Code Review、单元测试、续跑推进。

![图 3  任务模板。点创建进入作业编辑，落盘仍是 jobs.yaml。](/assets/03-templates.png)

### 我的任务

Pack 任务：填研发Id = 续跑（Pack 随题只读）；留空 = 新 Pack 任务。提示词任务不填 packId，按行写 skillPaths。不要为了试跑去改 `pack-load.yaml`。

![图 4  我的任务列表：启停与立即执行在行内。](/assets/04-jobs.png)

给已有题加每日续跑：详情 →「加入定时」→ 确认 Pack 任务、研发Id、续跑打开 → 调度（截图环境常用每天 04:00）→ 启用 → 先立即执行。同一题不要第二条续跑作业。

![图 5  编辑 Pack 任务：类型、Pack、研发Id、续跑、融融监看。](/assets/05-job-edit-pack.png)

提示词任务：新建 → 类型选提示词 → skillPaths 前缀必须是 `skills/global/`、`skills/hourly/`、`skills/local/`、`skills/pack/`。

### 看这一次跑得怎样

一次触发一条 Run。续跑失败：改账本 next，再跑同一条作业。

![图 6  执行历史：按任务或研发Id 筛选。](/assets/07-runs.png)

开了融融看报告 action：`verified` 可收；`confirm` 还有缺口；`needs_user` 停下来看双 AI 对话。

![图 7  执行详情：日志、融融报告、对话留痕。](/assets/08-run-detail.png)

### 融融助手和监看

助手问「这题怎么开」「next 是什么」。夜间盯场不走这一页。作业上「融融监看」开 = 她盯；关 = 只用问询。盯场说明在「定时任务 → 融融监看」。

![图 8  融融助手。监看验收不走这里。](/assets/10-companion.png)

![图 9  融融监看：盯场说明、轮次、空闲多久发问询。](/assets/09-supervisor.png)

设置页（加载配置、工作方式、Skills、平台能力、系统仓库、健康检查）见上文「加方法不必换骨架」。第一次用可读「帮助 → 使用说明」。

![图 10  使用说明。](/assets/18-help-usage.png)

## 附录：五个词

| 词 | 意思 |
|----|------|
| Pack | 可替换的方法包。开题插入一块；官方四套只是当前插头 |
| 装载结果 | 底座算出的技能路径、文档地图、产物根、入口 Agent；宿主只认这一份 |
| 账本 | 题目录里的 `topic-progress.md`（summary / next / native_hint）；续跑真源 |
| 四槽 | 技能挂载层：global / pack / hourly / local |
| 三插件 | 生产宿主固定顺序：`bh-pack-skills` → `bh-session-welcome` → `bh-dev-runtime` |
