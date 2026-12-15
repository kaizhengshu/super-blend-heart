# 2026-09-24 跑批任务真源拆分：系统运维类 / 用户任务

> 状态：设计已确认（用户 2026-09-24 澄清），实现中。
> 上游现状：`design-blend-heart/CURRENT.md` §4 控制面 SSOT、§5 Pack 模型；`specs/2026-08-06-控制台与跑批-design.md`（跑批 SSOT）。
> 相关既有设计：`specs/2026-09-09-模板与任务管理范围-设计.md`（§8 系统运维类随升级包分发并强制覆盖）、`specs/2026-09-11-删除active-pack按题解析-设计.md`。

## 1. 问题

`control/batch/jobs.yaml` 同时装两类语义完全不同的任务：

| 类别 | 例子 | 谁维护 | 升级包行为 |
|------|------|--------|-----------|
| 系统运维类 | 定时归档执行历史、使用情况日报推送、底座通知拉取 | 底座（升级包按任务 ID 强制覆盖，仅保留本机 `disableAudit`） | 覆盖 |
| 用户任务 | 用户自己加的提示词/流程任务 | 用户 | 不得触碰 |

两类混在一个文件里的后果：

1. **升级即风险**：`apply-update` 的 `mergeMaintenanceJobs` 用「读整文件 → 改内存 → 覆盖整文件」写入（`bh-batch-jobs-lib.js` 的 `upsertJob`/`writeJobsDoc`），用户任务与底座任务共用一个物理文件，任何写入路径都可能误伤。
2. **口径不一致**：打包侧 `make-release.mjs:261` 的 `isDistributableMaintenanceJob`（多一条 `visibility`、不认 `baseProtection`）与运行侧 `bh-batch-jobs-lib.js:656` 的 `isBaseMaintenanceJob` 判定不同；前端 `BatchJobList.vue:39` 又复刻了第三份。同一台机器上「哪些任务算系统运维」有三个答案。
3. **本机文件被升级改写**：`control/batch/jobs.yaml` 在 git 管理下，又会被本机运行时与升级包反复重写（序列化重排、头注释重写），工作树长期脏。

## 2. 需求（用户原话）

> jobs.yaml 应该拆分。**系统运维类留在当前位置**（`control/batch/jobs.yaml`），**用户任务放到 `.config`**；因为 super-blend-heart 整个在 git 管理下，不能因为改动了系统运维类而影响用户加的任务。

澄清后的三条决定：

1. **位置**：系统运维类 = `blend-heart/control/batch/jobs.yaml`（不变）；用户任务 = 用户配置目录（按 `project_map.md` 的模式管理，真值在本机、不入 Git、仓库只留模板）。
2. **升级策略**：系统运维类**继续随离线升级包分发并按任务 ID 强制覆盖，只保留 `disableAudit`**（沿用 `mergeMaintenanceJobs` 现有语义，不新增字段级三方合并）。
3. **判定口径**：一条任务是否属于「系统运维类」= **控制台「工作类型」(`/batch/work-types`) 里「系统运维」类型树**（`registry/work-types.yaml` 的 `system` 根及其子类，用户可在 `control/work-types.yaml` 下扩子类）。

> **事实补充（实现期核对）**：`control/batch/jobs.yaml` 本身已被 `blend-heart/.gitignore:47` 忽略，是**本机运行期文件**（与 `project_map.md` 同类），并非 Git 跟踪文件。用户所说的「整个在 git 管理下」指的是仓库整体；隔离的真正价值来自**升级包按任务 ID 强制覆盖**这个写入通道。这不改变任何结论——反而说明拆分后两份真源都是机器本机的，区别只在「谁能覆盖」。
>
> 另一处实现期核对：需求原文里的第一句「一个在当前位置，放的是用户任务」与澄清结论相反；**以澄清为准**（系统运维类留在 `control/batch/jobs.yaml`，用户任务进用户目录）。

## 3. 设计

### 3.1 两个 store

| store | 路径 | 归属 | 入 Git | 升级包 |
|-------|------|------|--------|--------|
| `system` | `control/batch/jobs.yaml`（`JOBS_YAML_REL`，不变） | 底座权威 | 是（维护者仓） | `bh-release.json.maintenance_jobs` 按 ID 强制覆盖，保留本机 `disableAudit` |
| `user` | `~\.config\blend-heart\control\batch\jobs.yaml` | 用户 | 否（树外，无需 ignore） | **不参与** |

用户 store 路径解析（对齐 `bh-user-config-lib.js` 既有模型）：

1. `BH_USER_JOBS_FILE`（绝对路径）→ 该文件。仅供验收脚本与诊断隔离使用，不写进任何用户文档。
2. 否则 用户配置目录下的 `control/batch/jobs.yaml` → `BH_CONFIG_HOME` 覆盖，缺省 `os.homedir()/.config/blend-heart/control/batch/jobs.yaml`。
3. 首次保存自动 `mkdir -p` 并创建文件。

读取顺序（对齐 `project_map.md` / `local-env.yaml` 模型）：
**用户文件 → 仓库模板 `config/user-jobs.yaml.example` → 空默认**。
用户文件不存在时**不**自动创建（`config/README.md:10` 口径：控制台保存时才创建）。

### 3.2 归属谓词（唯一真源）

```
isSystemOpsJob(root, job)
  = matchesType(root, job, "system")        // work-types「系统运维」类型树（含用户扩子类）
  || job.visibility === "maintenance"        // 显式底座维护范围
  || isBaseMaintenanceJob(job)               // scope/managedBy=base、baseProtection
```

- 与前端既有规则 `BatchJobList.vue:39-41` **完全一致** —— 这不是新造口径，而是把已经存在于前端的判定上收为唯一真源。
- **两个轴保持分开**：
  - 「文件归属」= `isSystemOpsJob`（本设计新增语义）。
  - 「底座维护守卫」= `isBaseMaintenanceJob`（暂停/删除二次确认、批量删除硬拒、`maintenance-audit.json`）**保持不变**，避免无关 UX 与守卫回归。
- 前端不再自行判定：API 返回 `systemOps` 布尔与 `store` 字段，前端直接用。

### 3.3 读写路由

- `listJobs` / `getJob` / `checkTopicEnrollment` / `listJobsWithUiStatus` / `allocateJobId` 一律**读两个 store 的并集**，每条记录附：
  - `store`: `"user" | "system"` —— 记录**实际**所在文件；
  - `systemOps`: boolean —— 按 3.2 的**应然**归属。
- `upsertJob(root, job)`：按 `isSystemOpsJob` 判定目标 store，写入目标文件；若同 id 记录存在于另一个 store，**从另一 store 删除（搬家）**，保证 id 全局唯一、不产生孤儿。
- `deleteJob` / `deleteJobs`：在包含该 id 的 store 中删除。
- `readJobsDoc`（无参）= 并集视图，保持既有调用方兼容；新增 `readJobStore(root, store)` / `writeJobStore(root, store, doc)` 供按 store 读写。
- `formatJobsYaml(doc, { store })`：头部注释按 store 写明真实路径，不再把用户文件写成 `# control/batch/jobs.yaml`。

### 3.4 存量迁移

`migrateJobStores(root)`（导出，幂等）：

- 读 `system` store；把其中 `isSystemOpsJob === false` 的记录搬入用户 store；
- 每条搬迁保留原始内容（仅重排序列化），`disableAudit`、`sourceTemplateId` 等全部保留；
- 结果返回 `{ moved: [{id, from, to}], ... }`，无变更时不写盘；
- 由 **`bh-console-api` 启动时显式调用一次**（`jobs.yaml` 的唯一写者，见 `control/batch/README.md` 写职责表），`apply-update` 收尾时也调用一次；
- **读路径一律不触发迁移**（早期草案曾在 `readJobsDoc` 里自动跑，2026-09-24 实现时废弃）：迁移会写 `control/batch/jobs.yaml`，让 doctor、验收脚本或任何只读消费者在「读一次」时改动运行期真源，风险不可接受。事故复盘见 §5.1。
- 同时导出以便控制台/`bh-doctor` 显式调用与验收断言。

### 3.5 升级链（离线包）

- **打包** `make-release.mjs`：改走共享库读取（删掉 L236/L269/L379 的硬编码路径）。
  - `maintenance_jobs` = system store 全部任务（再按 `isSystemOpsJob` 兜底过滤）。
  - `template_jobs` = **两个 store 的并集**中带 `sourceTemplateId` 的任务（保持拆分前语义不变）。
  - `release-excludes.json:18` 继续排除 `control/batch/jobs.yaml`：系统运维类的分发通道仍是 manifest 里的 `maintenance_jobs`，不改文件级合并。
- **落地** `apply-update.mjs`：
  - `mergeMaintenanceJobs` 的强制覆盖判据由 `incoming.type === "system-maintenance"` 改为 **`isSystemOpsJob`**（类型树子类如 `system-health` 同样强制覆盖）；保留 `disableAudit` 的既有条件不变。
  - 合并结束后（非 dry-run）调用一次 `migrateJobStores(target)`，把老机器 `jobs.yaml` 里的用户任务搬走。
  - **首次从旧底座升级的兼容**：`apply-update` 动态 import 的是**目标机**的库；文件计划在 `L1026` 就已落盘、`mergeMaintenanceJobs` 在 `L1212` 执行，因此正常情况下拿到的是新版库。仍加能力探测：库上不存在 `isSystemOpsJob`/`readJobStore` 时退化为旧行为（按 `type === "system-maintenance"` 判、写 `control/batch/jobs.yaml`）——旧库的单一文件**就是** system store 路径，语义正确。
- **不入 bootstrap**：`apply-update` 不新增顶层 import（继续动态 import 目标库），`OC_BOOTSTRAP` 无需变更。

### 3.6 控制台

- `GET /api/v1/batch/jobs`：每条任务带 `store` / `systemOps`；新增可选 `?store=user|system` 过滤（诊断与验收用）；`scope`/`includeBase` 语义不变。
- 前端 `BatchJobList.vue`：改用 `row.systemOps ?? 本地兜底`；「我的任务」与折叠区「系统运维任务」的分组结果不变；页脚与 `consoleHelp.js` 文案写明两份真源路径。
- `bh-web` 其余页面经 HTTP 拿到同样的字段，无需改动。

## 4. 改动清单

| 文件 | 改动 |
|------|------|
| `.opencode/lib/bh-work-type-tree-lib.js` | **新增**：纯类型树（`loadWorkTypes`/`getWorkType`/`matchesType`/`workTypeTree`/`SYSTEM_WORK_TYPE_ROOT`），只依赖 `bh-pack-mount-lib` |
| `.opencode/lib/bh-work-types-lib.js` | 改为从树库 re-export 读取与匹配函数，保留全部既有导出（CRUD/usage 不动） |
| `.opencode/lib/bh-batch-jobs-lib.js` | 双 store 读写/路由/迁移；`formatJobsYaml` 支持 store 头注释；新增 `jobStoreOf`/`isSystemOpsJob`/`readJobStore`/`writeJobStore`/`listJobsOfStore`/`userJobsPath`/`migrateJobStores` |
| `config/user-jobs.yaml.example` | **新增**用户任务模板 |
| `config/README.md` | 模板表 + 读取顺序补一行 |
| `control/batch/README.md` | 文件表补用户 store 与写职责 |
| `tools/bh-console-api/index.mjs` | job 列表返回 `store`/`systemOps` + `?store=` 过滤；启动时显式跑一次 `migrateJobStores`（jobs.yaml 唯一写者） |
| `tools/bh-base-update/make-release.mjs` | 去硬编码，按 store 收集 `maintenance_jobs` / `template_jobs` |
| `tools/bh-base-update/apply-update.mjs` | 覆盖判据改 `isSystemOpsJob`（含能力探测）+ 迁移调用 + 报告 rel |
| `bh-web/src/views/BatchJobList.vue` | 用 API 判定；页脚两份真源 |
| `bh-web/src/copy/consoleHelp.js` | 帮助文案 |
| `.opencode/agents/bh-rongrong.md` · `bh-agent/agents/bh-rongrong.md` | 提示词里的真源声明（两份副本） |
| `verification/scripts/*` | 新增 `test-job-store-split.mjs`（含读路径无副作用断言）；新增 `helpers/isolate-user-jobs.mjs`，16 个动 jobs 的脚本按首行 import 隔离用户 store；`test-p6-full-workflow.mjs` 的 S5 断言改为查并集真源。隔离扫描报告：`verification/reports/2026-09-24-验收脚本用户任务隔离-报告.md` |
| `design-blend-heart/CURRENT.md` | §4 控制面 SSOT 表补用户 store，决策时间线追加 |

## 5. 兼容性与回滚

### 5.0 存量用户升级安全性（分发渠道 = 人工合并到 master + 用户 git pull）

本次不走离线升级包。在该渠道下必须逐个确认：

| 检查 | 结论 | 证据 |
|------|------|------|
| `control/batch/jobs.yaml` 会被 pull 覆盖吗 | **不会** | 未被 Git 跟踪且已被忽略（`blend-heart/.gitignore:47`；`git ls-files` 无此文件）。用户现有任务文件在 pull 时原封不动 |
| 有脚本会把 `jobs.yaml.example` 覆盖到 `jobs.yaml` 吗 | 没有 | 全仓无 `jobs.yaml.example` 的复制逻辑 |
| 迁移什么时候发生 | 用户下次**重启控制台**时（`bh-console-api` 启动调用），或跑 `apply-update` 时 | `tools/bh-console-api/index.mjs` 启动段 |
| 迁移会不会删掉用户自建任务 | **不会**，只搬不删 | 演练：3 条系统运维 + 5 条自建 → 用户目录 5 条、底座文件 3 条、总数守恒 |
| 迁移中途失败怎么办 | 备份 + 回读校验，宁可不动 | ① 迁移前把原始文件备份到用户目录 `user-jobs.pre-split.bak.yaml`；② 搬走的 id 必须能从新家回读到，否则**不写旧文件**并返回 `ok:false` |
| 用户不重启控制台会怎样 | 无损失，只是暂时「混合态」 | 新库读的是并集视图；新任务进用户目录，老任务仍在 `jobs.yaml`，下次重启自动归拢 |
| 用户目录不可写会怎样 | 不迁移、不丢数据 | 回读校验失败 → 旧文件保持原样；控制台启动日志与升级报告都会打出提示 |
| 用户怎么知道任务被搬了 | 迁移发生时自动写一条控制台通知 | 「通知与待办」显示：条数 / 新位置 / 原件备份路径 / 为什么搬 / 在哪里管理，并明确「没有任务丢失」；`dedupeKey` 保证不重复打扰 |

### 5.0.1 为什么不做「点『我的任务』触发迁移」

曾评估「用户在控制台点『我的任务』时自动跑一次性迁移脚本」，结论是**不做**，理由三条：

1. **对覆盖范围零增益**。能点「我的任务」的前提是控制台已经在跑，而启动时已经迁移过了；而让前端发出新请求，服务端必须已经是新代码——也就是**同一个「已重启」前置条件**。真正会漏的场景是「pull 了但控制台一直没重启」，此时前端也是旧包、新接口根本不存在，点了也没用。
2. **把写副作用塞回读路径**。这正是本设计 §5.1 事故的同一反模式（`readJobsDoc` 里自动迁移）；列表接口属于读路径，不应改写真源。
3. **有真实并发窗口**。列表接口可能在任何时刻被调用，而调度器 tick 与 runner 可能正在回写同一条任务（`completedAt` / `sessionId`）。启动时迁移之所以安全，是因为它被刻意排在后台调度循环**之前**（`tools/bh-console-api/index.mjs` 中迁移调用先于 `setInterval(bgTick, interval)`）——这个「安全时刻」是启动独有的，点击不具备。

若日后确实需要「用户主动触发」，正确形态是**独立的幂等 POST 接口 + 明确按钮**（例如 `POST /api/v1/batch/jobs/migrate-stores`），并加两条守卫：有 run 在跑时拒绝、返回结构化结果（搬了几条 / 搬到哪 / 备份在哪）。**不要**藏在列表 GET 里。

> **最终决策（2026-09-24，用户拍板）**：**不做**点击/页面触发。
> 过程：先按「点『我的任务』跑一次」实现过（`POST /api/v1/batch/jobs/migrate-user-jobs` + 前端 onMounted + 只跑一次的标记 + 并发守卫），
> 实现中撞到一个真实坑——验收脚本会在共享 `runs-index.json` 里留下**没有 run 文件的陈旧 running 条目**，只按 `status==="running"` 判「有任务在跑」会让整理被永久挡住；
> 修正判据为「index 说 running **且** run 文件在心跳窗口内」后，用户最终选择**放弃该能力**，改为提示用户自行备份、手动迁移。
> 该能力代码已整体回滚；`migrateJobStores` 与启动迁移、迁移通知均保留。
> 回滚时顺带确认：**迁移入口必须避开并发**这件事成立，但「有 run 在跑」的正确判据是 run 文件的存活，而非 index 的 status——留档备查。

推送前自检（维护者执行）：

```bat
cd blend-heart
node verification/scripts/test-job-store-split.mjs
node tools/bh-doctor/index.mjs
```

**残余风险（需知悉）**：用户 store 是**机器级**路径（`os.homedir()`）。若控制台以**另一个 Windows 账户**（服务/计划任务）运行，迁移会把任务写进那个账户的用户目录、并从 `jobs.yaml` 移除，而用户在自己的会话里看不到它们——此时靠 `user-jobs.pre-split.bak.yaml` 可完整恢复。标准启动方式 `start-bh-web.bat` 在用户会话内运行，不触发该场景。

**本次未覆盖、但建议尽快处理的同类风险**：`control/work-types.yaml`（控制台「工作类型」页写入的**用户自建类型**）是**被 Git 跟踪**的文件。用户若在控制台加过自定义类型并 `git pull`，一旦上游也改了该文件，pull 会被拒绝或产生冲突（不会静默丢失，但更新会卡住）。它与本次拆分同属「用户数据落在跟踪文件里」这一类问题，建议按本设计的同一模式（真值移用户目录 + 模板入库 + `.gitignore`）单独改造。

### 5.1 事故复盘（实现期，2026-09-24）

早期草案让 `readJobsDoc()` 在**读路径**自动迁移。实现后我用 `BH_CONFIG_HOME=<临时目录> node tools/bh-doctor/index.mjs` 做回归，
doctor 读了一次真实 root 的任务真源 → 自动迁移把用户任务 `job-ekaowz` 从真实 `control/batch/jobs.yaml` 搬进**临时**用户目录 →
进程结束临时目录销毁，**该任务丢失**（内容已从会话开始时的读取记录原样恢复）。

根因是两点叠加：① 读操作产生写副作用；② 用户 store 可能被指向临时位置，而迁移对源文件的删除是无条件的。
修正：迁移改为**显式调用**（`bh-console-api` 启动 + `apply-update` 收尾），读路径无副作用；
`migrateJobStores` 先写用户 store 成功后再写系统 store；验收脚本统一用 `helpers/isolate-user-jobs.mjs` 隔离。

教训：**任何「读一次就顺手写运行期真源」的设计，都要先问清写权限归谁**（此处归 `bh-console-api`）。

### 5.2 其余权衡

- **读**：`readJobsDoc()` 仍是并集，`listJobs`/`getJob` 行为对外不变（仅多两个字段，`formatJobYaml` 的固定键序会忽略它们，不会写进文件）。
- **写**：`upsertJob` 新增「搬家」语义。副作用有两面：
  - 把一条系统运维任务的工作类型改成非系统运维类，会把它移到用户 store，从而**逃出**升级覆盖；下次升级包把它按 ID 重新写回 system store 并删除用户 store 中的同名记录，自愈。
  - 反过来，用户在控制台**新建**一条工作类型选在「系统运维」树下的任务，会落进 `control/batch/jobs.yaml`（即底座文件）——这与拆分前 `type=system-maintenance` 的落点完全一致；升级只按包内清单的 ID 覆盖，本机独有、包里没有的运维任务不会被删除或改写。
- **回滚**：删掉用户 store 文件、把 `control/batch/jobs.yaml` 恢复为单文件即可退回旧行为；`isSystemOpsJob` 谓词与 store 路由都集中在 `bh-batch-jobs-lib.js` 一处。
- **`userJobsPath(root)` 不依赖 root**（与 `project_map.md` 同模型：用户目录是**机器**级）。因此 `apply-update --target <别的目录>` 时，归属用户的模板任务会落进运行升级这台机器的用户目录，而不是 target 内部——这是既定语义（同事在本机升级自己的底座时 target 就是本机底座），升级报告会明确列出这类任务的落点。
- **验收脚本污染风险**：用户 store 落在真实用户目录，所有直接写 jobs 的验收脚本必须隔离，否则会污染开发者本机配置。这是本设计的主要回归面。

## 6. 验收

新增 `verification/scripts/test-job-store-split.mjs`（67 项断言）覆盖：

1. 归属谓词：`system-*` 子树（含 `system-health`）、用户自定义挂 `system` 下的类型、`visibility=maintenance`、`scope=base`/`baseProtection` 都进 system store；`other`/`engineering-task` 进 user store；**类型目录缺失时内置 `system*` 前缀兜底**。
2. 写路由与搬家：user → system、system → user 各一次，断言两文件内容与 id 唯一。
3. 并集读：`listJobs`/`getJob`/`listJobsWithUiStatus` 都能看到两个 store；`listJobsWithUiStatus` 带 `store`/`systemOps`，`listJobs` 记录保持干净（不污染写入）。
4. **读路径无副作用**：`listJobs` 后 `jobs.yaml` 与用户目录都不得被改动。
5. `checkTopicEnrollment` 跨 store 生效（同一 topicId 不可被两个续跑 job 占用）；`allocateJobId` 不与另一 store 撞号。
6. 删除与批量删除在所在 store 内生效；系统维护任务单删仍需二次确认（守卫不变）。
7. 迁移：构造「system 文件里混着用户任务」的存量，**显式** `migrateJobStores` 搬迁、幂等、保留业务字段（含 `sourceMessageId`）、无重复 id。
8. `writeJobsDoc` 按归属分流（不再把并集灌进底座文件）且「并集读 → 分流写」往返不丢记录。
9. 用户 store 路径解析（`BH_CONFIG_HOME` / `BH_USER_JOBS_FILE`）与 `project_map` 模型的模板回退（缺用户文件时读模板、不自动创建）。
10. `isBaseMaintenanceJob` / `isSystemMaintenanceJob` 行为与拆分前逐项一致。

其余验收：
- `bh-doctor` 新增两条健康项：`control/batch/jobs.yaml` 就绪（条数 + 来源）与**任务真源无跨 store 重号**。
- `test-p6-full-workflow.mjs` 的续跑夹具改为动态取真实研发题（原写死 `flow-topic-1` 触发 J12，导致 S2/S5 恒失败），S5 断言改为查并集真源；该测试现为 `ALL PASS`。
- 回归（隔离后全部通过）：`test-batch-jobs-lib`、`test-batch-success-notification`、`test-companion-agent`、`test-template-governance`(35)、`test-batch-runner-fixes`、`test-p1/p3-batch-e2e`、`verify-batch-eight-fixes`(16/16)、`test-work-types`、`test-work-type-maintenance`、`test-p6-full-workflow`、`bh-doctor`(49 OK)。
- 升级包实测：`make-release` 后 `maintenance_jobs` 仍恰好 3 条系统运维任务、`control/batch/jobs.yaml` 仍不进包、新文件（`config/user-jobs.yaml.example`、`.opencode/lib/bh-work-type-tree-lib.js`）随包分发。
- 已知未修（既有，不在本设计范围）：`test-base-update-template-merge.mjs` / `test-template-jobs-upgrade.mjs` 因脚手架缺 `.opencode/node_modules/yaml` 跑不完；`test-p2-batch-e2e` / `test-p6-console-api` 因平台模板 `tpl-platform-cr` 漂移失败。详见 `verification/reports/2026-09-24-验收脚本用户任务隔离-报告.md`。

## 7. 不做

- 不改 `mergeMaintenanceJobs` 的字段级合并策略（继续整体覆盖 + 保留 `disableAudit`）。
- 不把 `control/batch/jobs.yaml` 移进发布包做文件级三方合并。
- 不改工作类型树本身、不改「我的任务/系统运维」分组与删除守卫语义。
- 不为用户 store 做「旧仓内位置」的历史迁移（历史上不存在该文件）。
