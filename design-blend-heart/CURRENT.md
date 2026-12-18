# CURRENT — blend-heart 已落地架构快照

> 2026-12-17　[执行、交接、验收与周期调度](specs/2026-12-17-BH统一执行与验收-落地核对.md)记录新版适用范围、Pack 文件、回退边界及尚未放行的场景。

> 现状核对：2026-09-23（用户配置路径、Pack manifest、会话技能隔离与控制台入口）。后文按日期列出的落地记录属于历史，不代表每项旧实现仍保持不变。
> 2026-08-21 工作区整合：移除嵌套 `super-blend-heart/` 层，仓库根上移一层；`blend-heart/` 现与 `design-docs/`、`design-blend-heart/`、`test-blend-heart/` 同级（pack output `../design-docs/<pack>` 映射不变）。  
> 用途：对齐「现在到底长什么样」。路径冲突以本文与现仓为准；更早 specs 作历史。  
> **结构图：** [`show_docs/diagrams/01-base-architecture.html`](./show_docs/diagrams/01-base-architecture.html) · 控制台帮助/架构图

## 1. 产品定位

2026-09-20 产物复验：题根保持 `task-topic.md` / `topic-progress.md` 同目录，`native_hint` 统一绝对路径；`bh-topic-artifacts-lib` 统一文件树与预览索引，明确登记的错放文件按实际位置展示与编辑，目录错误不阻断续跑。规则见 `specs/2026-09-17-pack-topic-output.md`。

公司在 **OpenCode** 上的方法与能力底座：统一配置、通用能力、可插拔 Method Pack。  
服务多业务仓；业务仓与任务产物均在底座外。观测面：`bh-web` 控制台 · `bh-agent` 融融。

## 2. 边界（硬）

| 是底座 | 不是底座 |
|--------|----------|
| `blend-heart/` | `../design-docs/`（L5 topic 产物） |
| | `../test-blend-heart/`（验收夹具） |
| | `../design-blend-heart/`（设计记忆） |
| | 公司业务仓（系统 ID + 用户目录 `project_map.md`） |

## 3. 分层 → 目录（现仓）

> 底座模板位于 `blend-heart/config/project_map.example.md`；用户配置位于 `~\.config\blend-heart\project_map.md`。

```text
config/                可提交模板（project_map / local-env），真值在用户目录
control/               L1 Pack 装载 · continuation · compaction-preserve · batch/
registry/              L2 登记册（packs · skill-mounts · doc-index · system-capabilities · system-nudge · welcome-boot）
packs/ · skills/       L2 工作方式正文 · 技能四槽（global/pack/hourly/local）
standards/ · docs/     L3 规范 · howto · stacks
.opencode/             L4 宿主（agents / plugins×3 / lib）
bh-web/ · bh-agent/    观测面（控制台 · 融融）
tools/ · verification/ 维护 CLI · 调度 · console-api · 测试
vendor/                上游只读镜像
```

设计真源：`design-blend-heart/specs/`。人类 howto：`blend-heart/docs/`。

## 4. 控制面 SSOT

| 文件 | 层 | 角色 |
|------|-----|------|
| `control/pack-load.yaml` | L1 | `disabled_packs`；当前控制台不保存全局 `active_pack` |
| `control/continuation/` · `control/compaction-preserve/` | L1 | 弱催办 / 压缩保全本机策略 |
| `control/batch/` | L1 | 跑批 SSOT：**系统运维类** jobs · templates · runs · deliveries |
| `control/token-meter/` | L1 | 公司额度适配与提醒配置；blend-heart 本地实验账本独立统计 |
| `packs/*/system-capabilities.yaml` | L2 | 共用能力挂不挂（proximity · compaction · weak_continuation） |
| `registry/packs.yaml` | L2 | **登记层**：Pack 开题/挂载索引 |
| `registry/system-capabilities.yaml` | L2 | 系统基础能力清单 |
| `registry/token-meter.yaml` | L2 | token 观测适配器、计算器、策略与隐私登记 |
| `registry/doc-index.yaml` · `system-nudge.md` · `welcome-boot.md` | L2 | 发现 INDEX · 系统提示 · 开题 boot |
| `registry/skill-mounts.yaml` + `~\.config\blend-heart\skill-mounts.yaml` | L2/本机 | Skill 默认挂载 + 用户追加；页面只写用户文件 |
| `~\.config\blend-heart\project_map.md` | 本机 | 系统 ID ↔ 路径（不入 Git；首次保存自动创建） |
| `~\.config\blend-heart\local-env.yaml` | 本机 | 工具链与身份配置；仓库仅提供模板 |
| `~\.config\blend-heart\control\batch\jobs.yaml` | 本机 | **用户任务**真源（不入 Git；模板 `config/user-jobs.yaml.example`）；系统运维类任务真源仍是 `control/batch/jobs.yaml` |
| 题目录 `topic-progress.md` | L5 桥接 | summary / next / native_hint（宿主写钩子 + skill） |

**装载唯一出口：** `resolveLoadResult()` → `.opencode/lib/bh-load-result-lib.js`  
**底座根探测：** 存在 `registry/packs.yaml`。

用户配置默认根来自 `os.homedir()`，`BH_CONFIG_HOME` 可覆盖。`project_map` / `local-env` 读取兼容旧文件迁移和模板回退；详情见 [`config/README.md`](../blend-heart/config/README.md)。文档的 `~` 不代表 Skill 路径解析器支持展开。

**已取消（勿恢复）：** `systems/` · `control/runtime/` · 宽口径万能 `config/` · 旧 P8 `batch-jobs.yaml` / `bh-batch*` v1 路径（现仓用 `control/batch/` 重设计）

## 5. Pack 模型

2026-09-20：本题文档产物目录由 `bh-topic-output-lib` 按 session → task-topic → 注册 output 校验并动态注入，人工/续跑改走 system.transform，跑批另走官方 system 并去重，用户消息不追加规则。Pack 原生文档输出根替换为本题目录，保留其下相对布局；业务代码和项目原有文档继续原位修改。不动态改写 system-nudge，不做全文件写入拦截，旧产物读取兼容保留。设计见 [`specs/2026-09-17-pack-topic-output.md`](./specs/2026-09-17-pack-topic-output.md)。

官方 Pack：`chat` · `superpowers` · `mattpocock`。
开题 `@bh-welcome` → 绑定 session 的 Pack → 按会话解析技能；**同一 session 不换 Pack**。
新交付文档写当前 Pack 有效 `output` 下的本题目录；业务代码与已有文档原位维护。`registry/packs.yaml` 指向各 `pack.yaml`，入口/output/skills 来自 manifest；合并时登记同名字段可覆盖 manifest。

2026-08-22 新增官方 Pack：`mattpocock`（mattpocock/skills 全量 25 技能投影，route `4`）。

## 6. AGENTS.md

工作区根 `AGENTS.md` 提供目录边界与维护入口；`blend-heart/AGENTS.md` 保留业务地图、跨仓读序、产物与执行环境规则。
开题交互由 `@bh-welcome` + 插件负责。

## 7. Skill 四槽

| 目录 | 加载 |
|------|------|
| `skills/global/` | guide 默认 common；Pack 受 `include_common` 控制 |
| `skills/pack/<pack>/` | 对应 manifest 的 `skills`（superpowers / mattpocock） |
| `skills/hourly/<name>/` | 按需；`pack_common_skills` 可常挂（如 topic-progress） |
| `skills/local/` | 默认挂载；运行时兼容 `local_skills: false`，控制台保存不保留该旧字段 |
| `vendor/` | 只读上游；经 pack/hourly 投影 |

2026-09-21：`skill` 目录与执行改由 `bh-session-skills-lib` 按会话 Pack 解析，子会话继承父会话；跑批追加路径绑定到 session。终端 `tui-plugins/bh-session-skills.js` 使 Skills 搜索复用同一会话目录，新增后需重开终端。`config` 仅保留 guide 基线，不再依赖全局 `skills.paths` / 交接文件隔离会话。见 [`会话 Skill 隔离修复`](specs/2026-09-21-session-skill-isolation.md)。
技能路径支持相对 `blend-heart/` 或绝对路径（定时任务 `skillPaths`、`registry/skill-mounts.yaml` 与 Pack skills 同口径）；用户追加项写入用户目录并在控制台 Skills 页编辑。
托管宿主与 `tools/bh-opencode.mjs` 使用独立配置扫描根，保留模型配置与登录数据，剔除原生用户技能目录的隐式发现。用户 `skill-mounts.yaml` 可用 `packs.<id>` 单独追加目录；见 [`宿主发现与 SDK 验证`](specs/2026-09-21-managed-skill-discovery.md)。

2026-09-21：退役 Assist 的工具注册、阶段管理器、开工 CLI、专属主 Agent 与模拟脚本已移除。共用运行时保留催办、压缩、邻近 AGENTS 和工人防递归；验证与当前 Pack 对齐。见 [`退役残留清理`](specs/2026-09-21-retired-assist-tools.md)。

## 8. 维护 CLI / 观测

| 命令 / 面 | 作用 |
|-----------|------|
| `node tools/bh-doctor/index.mjs` | 底座体检 |
| `node tools/topic/bh-topic-*.mjs` | topic 契约 |
| `node tools/bh-console-api/index.mjs` | 控制台 API（:8787） |
| `node tools/bh-scheduler/index.mjs` | 跑批调度 |
| `bh-web/` | 控制台前端 |
| `bh-agent/` | 融融个人助手（长期记忆、委托/提醒、主动消息、晨晚回顾），兼顾底座导引/跑批监看 |
| `bh-agent/personal/` · `/api/v1/agent/personal` | 隔离的个人领域：store / policy / runtime / model / routes / context / chat-intents；个人状态 `control/agents/personal/` 不入库、不分发；控制台启动独立后台循环，不写 batch jobs；见 [Personal Agent 设计](specs/2026-12-15-融融Personal-Agent-设计.md) |
| `bh-agent/personal/toolbox/` · `/api/v1/agent/personal/toolbox` | 融融宝箱的独立工具登记与执行；预设真实记录查询、工作小结及提醒/整理/记忆表单入口，前端在 `features/personal/toolbox/`；见 [宝箱工具箱设计](specs/2026-12-15-融融宝箱工具箱-设计.md) |
| `tools/bh-console-api/index.mjs` | 融融统一随主控制台启动：个人API、聊天路由、后台循环同一宿主；移除临时独立启动脚本和8788代理入口 |
| `POST/GET /api/v1/agent/chat/stream` · `/api/v1/agent/chat/cancel` | 融融可续接真实 SSE：乱序归并、工具状态、最终对账、按 requestId 幂等与确认取消；观看断线不取消模型；见 [新版流式与像素陪伴](specs/2026-12-15-融融流式会话与像素陪伴-设计.md) |
| `GET /api/v1/token-meter/overview` | 公司额度快照与 blend-heart 本地消耗、健康卡、实验预测 |
| `GET /api/v1/token-meter/breakdown` | 底座/Pack/任务/未知归因与模块分布；支持 taskId/packId/modelId 过滤 |
| `GET /api/v1/token-meter/timeseries` | 北京时间小时趋势，拆分底座/Pack/任务/未知 |
| `GET /api/v1/token-meter/tasks` | 按任务 ID 汇总总量、归因、来源、模块、模型和事件数 |
| `GET /api/v1/token-meter/alerts` | 公司额度/本地实验指标的 notify-only 提醒与去重键 |
| `GET/PUT /api/v1/token-meter/budget` | 公司额度适配与本地实验提醒配置 |

隐藏 BH 控制中心 `/bh-control-center`（品牌三击）提供公司接口推送分页与通知池管理；页面与通知拉取/日报任务共享 `bh-web/public/bh-control-config.json`，实际服务地址以该配置为准。`../test-blend-heart/bh-control-mock/` 是独立 HTTP 验收服务（默认 8791），不是当前生产服务地址。消息删除与归档后保留 72 小时接收凭据。见 [控制中心设计](specs/2026-09-20-bh-control-center.md)。

## 9. 改造检查清单

- [ ] 新 Pack：`registry/packs.yaml` + `packs/<id>/` + 薄 Agent  
- [ ] hourly 正文：`skills/hourly/`，不进 `.opencode/skills/`  
- [ ] 跑 `verification/README.md` 相关单测 + `bh-doctor`  
- [ ] 设计先落 `design-blend-heart/specs/`，再动代码  
- [ ] 架构图变更同步：`show_docs/diagrams/01-base-architecture.html` + 控制台帮助/架构图  

## 9.1 模板与定时任务管理范围（2026-09-09）

模板和 Job 的执行底层仍统一，管理属性独立表达：底座范围/用户范围、Git/本地分发、审核状态、来源链和可见性。旧平台模板兼容为“底座/已发布”，旧自定义模板兼容为“用户/仅本地”，旧 Job 默认是用户任务；底座通知拉取任务按来源和通知配置兼容识别为底座维护任务。

用户模板点击“升级为底座模板”立即生成新的待人工审核候选，原模板和已有任务保留；审核接口只记录通过/驳回状态和意见，不自动执行 Git。底座模板可以复制为独立用户模板，后续修改互不覆盖。

任务列表默认只展示“我的任务”，底座维护任务收在低强调的折叠区；暂停、删除和批量删除底座任务需要后端确认影响并填写原因，成功停用/删除会留下维护审计。详细契约见 [`specs/2026-09-09-模板与任务管理范围-设计.md`](./specs/2026-09-09-模板与任务管理范围-设计.md)。

## 10. 决策时间线（索引）

2026-09-17：跑批在途无进展收口（[设计与模拟验证](specs/2026-09-17-runner-no-progress-recovery.md)）：连续无可见进展默认 5 分钟结束为 `incomplete/stalled_in_flight` 并尝试 abort；工具内容变化重置预算，busy/heartbeat 不算进展。工具详情按内容更新，HTTP 读取增加超时边界。明确权限拒绝时当前 session 仅注入一次替代方式提示；新的权限拒绝指纹直接失败并记录日志。完全静默的长命令须调整 `opencode.stuckInFlightMs`。

| 日期 | 文档 | 状态 |
|------|------|------|
| 2026-07-23 | `specs/2026-07-23-底座架构-需求讨论.md` | 架构 SSOT |
| 2026-07-27 | `specs/2026-07-27-目录结构-重设计.md` | R1 已落地 |
| 2026-08-06 | `specs/2026-08-06-控制台与跑批-design.md` | 跑批/控制台 |
| 2026-08-17 | `show_docs/diagrams/01-base-architecture.html` | 结构图对齐现仓 |
| 2026-08-22 | 集成 mattpocock/skills 为第 5 个 Pack（`registry/packs.yaml` · `skills/pack/mattpocock` · `vendor/mattpocock-skills`） | 已落地 |
| 2026-08-23 | bmad 运行时桥（`tools/bh-bmad/`，Node 环境无关）+ 恢复 `_bmad` junction + `project-context.md` 按用户目录 `project_map.md` 自动生成 + 产物统一 pack output（`specs/2026-08-23-bmad-runtime-bridge-设计.md`） | 已落地 |
| 2026-08-24 | 控制台托管 OpenCode 自愈 + 自动定位（`specs/2026-08-24-opencode托管自愈-设计.md`）：探测失败限频自动接管/拉起，不再依赖 PATH；补齐 `.opencode` 缺失的 `yaml` 依赖，恢复调度器启动 | 已落地 |
| 2026-08-24 | OpenCode HTTP 路由教训：v2 优先（`specs/2026-08-24-opencode-api-v2路由-教训.md`）：旧 `/api/session/:id/*` 的 prompt 空完成与 message 缺正文同源，发送/展示链统一改 v2 路由；配 `.cursor/rules/opencode-http-v2-first.mdc` + 静态回归测试 | 已落地 |
| 2026-08-24 | 任务详情 Pack 产出展示 + forceComplete 环境阻塞收口（`specs/2026-08-24-任务详情Pack产出与forceComplete收口-修复.md`）：Pack 产出按 topic-progress native_hint 收集、不同路径如实标注；forceComplete 下环境缺失工具阻塞确定性按完成收口，杜绝 confirm 死循环 | 已落地 |
| 2026-08-26 | 研发任务详情 md 预览修复 + 打开文件夹：`bh-topic-files-lib` 对齐 `isMarkdown` 字段（md/.markdown 渲染）、新增 `files/open-folder` 接口，详情页面包屑右侧加「📂 打开文件夹」一键定位文件所在目录 | 已落地 |
| 2026-08-26 | 底座离线分发更新工具（`tools/bh-base-update/` + `update-base.bat`）：维护者打包（剔除产物/日志/缓存/本机私有 → zip，捆绑 Node 运行时与前端产物）+ 同事端三方合并（保留本地工具）、自动重建并重启控制台；三种入口：页面「离线升级」（上传/生成/下载，内嵌三栏冲突解决 + 更新内容/升级清单）、zip 根脚本老项目更新、zip 根脚本从零新建；防版本降级；首升保守模式（设计：`specs/2026-08-26-底座离线分发增量合并-设计.md`） | 已落地 |
| 2026-08-28 | 技能路径绝对路径支持：定时任务 `skillPaths` 与 `packs.yaml` skills 均可配置绝对路径（`specs/2026-08-28-技能路径绝对路径支持-设计.md`） | 已落地 |
| 2026-08-28 | 融融聊天展示清洗：OpenCode 双写同文本 user 消息折叠去重 + 过滤「已加载邻近 AGENTS.md」运行时系统通知（`specs/2026-08-28-融融聊天展示去重与杂讯过滤-修复.md`） | 已落地 |
| 2026-08-28 | 融融聊天 internal 闪现与提问双写根因修复：`waitForPromptLanded`/`waitForAssistantReply` 引用的 `safePollFetch` 提升为模块级定义 + 前端错误信息优先 `body.message`（同 spec） | 已落地 |
| 2026-08-28 | 融融聊天 60s 超时收口：前端请求 60s 中止、后端等待 60s、超时提示「回复超时」且不再卡思考中；轮询在真回复落库前保留超时提示（同 spec） | 已落地 |
| 2026-08-28 | compaction-restore 卡死修复：恢复提示改 noReply + synthetic 落盘，不再同步等模型回合（`specs/2026-08-28-compaction-restore卡死-修复.md`） | 已落地 |
| 2026-08-28 | 控制台「环境与能力」新增 AGENTS.md 页：单独展示工作区根/底座两份 AGENTS.md，支持编辑保存（`specs/2026-08-28-控制台AGENTS-md展示编辑-设计.md`） | 已落地 |
| 2026-08-28 | opencode 托管启动路径含空格修复：`.cmd/.bat`（shell:true 走 cmd.exe /c）路径带空格时自动加引号，不再因空格截断导致秒退（`tools/bh-batch-runner/opencode-managed-lib.mjs`） | 已落地 |
| 2026-08-28 | Cron 表达式填写优化：CronHint 填写提示（5/6 段格式 · 字段范围 · 示例 · 宏）+ 常见表达式人话翻译；定时任务编辑页「校验并预览最近 3 次」执行时间（`/api/v1/batch/cron/preview`，Asia/Shanghai；`bh-cron-lib` validateCron/nextRuns） | 已落地 |
| 2026-08-28 | 控制台新增「任务执行规范」页：GET/PUT `/api/v1/batch/execution-standards` 展示/编辑 `control/batch/execution-standards.md`（无人值守批跑系统提示词真源），保存后下一轮跑批生效 | 已落地 |
| 2026-08-28 | 定时任务提示词结构化组装：初始任务 prompt 统一「角色与目标 → 本次任务 → 执行要求 → 本机工具环境」四节；无人值守规范与批跑运行纪律不进用户消息，由 `composeExecutionSystem` 经 system 字段注入（插件兜底同步）；`index.mjs` 删硬编码前置块改传 roleLabel（`specs/2026-08-28-定时任务提示词结构化组装-修复.md`） | 已落地 |
| 2026-08-28 | 融融监看提示词同步结构化：`composeSupervisorTemplate` 改为「角色 → 本轮上下文（任务/回复）→ 监看要求」三节；轮次不进提示词（maxRounds 代码硬闸，避免误解为循环），L2 验收 ad-hoc 提示词对齐（同 spec） | 已落地 |
| 2026-08-28 | 离线升级包功能优化（`specs/2026-08-26-底座离线分发增量合并-设计.md` §14）：`control/batch/console-api.pid` 等运行时标记不进包/不覆盖；`system-nudge.md` 的 `[bh-env-gate]` 本机门禁块变化免更新（仅门禁变化自动保留本地，真实变更合并时也保留本地门禁）；冲突处理页新增「一键全部用新版 / 一键全部保留本地」批量解决；明确 node_modules 口径（常规依赖不随包、仅 `.opencode/node_modules` 插件运行时随包更新） | 已落地 |
| 2026-09-01 | 待确认删除机制（`specs/2026-08-26-底座离线分发增量合并-设计.md` §14.7）：升级包缺失文件不再自动删除，登记 `.bh-base/pending-deletions.json` 由用户确认（保留→user-keeps 永久记住 / 删除→备份 `.deleted` 后删）；控制台「待确认删除」页 + 查看差异/保留/删除/批量 + 本机保留文件查看/定位；CLI `--delete-pending`；`--trust-base` 仍直接删；node_modules 静默保留 | 已落地 |
| 2026-08-28 | 批量任务「上游静默重试」分支 `patchRun(...).catch` TypeError 修复：`patchRun` 为同步函数，改 try/catch + warn 日志（live 与 `.bh-base/shadow` 两份 `tools/bh-batch-runner/opencode.mjs` 统一），不再中断重试链路；排查文档 `design-docs/bh-dev-assist/opencode-两处故障排查修复文档.md`（含公司机器 401 登录态失效判断体检与重链 SOP） | 已落地 |
| 2026-08-30 | 离线升级包本机文件白名单（`tools/bh-base-update/keep-local.json`，`specs/2026-08-26-底座离线分发增量合并-设计.md` §14.5）：白名单路径升级时永不删除/覆盖/不产生冲突，本机缺失且底座提供才补齐；`--trust-base` 也不越过；发布包优先带新版白名单策略 | 已落地 |
| 2026-08-30 | 融融聊天孤儿消息自愈：`hasInFlightAssistant` 新增 `orphanMs` 阈值，超时未完成的孤儿 assistant 消息不算在途（跑批默认语义不变）；`waitForAssistantReply` 透传 `orphanMs`，避免聊天等待被孤儿空壳卡住 | 已落地 |
| 2026-08-30 | 401 模型级认证错误无人值守自愈：消息流检测 APIError 401 + `parts=[]` → 自动 `restartManagedOpencode`（等价「开启链接」）→ 等待网页自动登录恢复（`authRecoverWaitMs`，默认 30s）→ 换新会话重发；`authRecoveryLimit` 可配置；`modelAuthErrorMessage` 判定（`opencode-两处故障排查修复文档.md`） | 已落地 |
| 2026-08-30 | 离线升级页体验修复（`specs/2026-08-26-底座离线分发增量合并-设计.md` §14.6）：打开文件夹改 ShellExecute 语义 + 隔离桌面检测指引；生成包后整页刷新、历史包列表含纯净包类型标签；冲突处理新增「整文件对比」视图 + 统一「先预览、后确认」；merge3 冲突块带各侧 base 改动区间，不等长区间不丢行 | 已落地 |
| 2026-08-31 | 提示词任务产物与开题纪律：`kind=prompt` 初始提示词新增「提示词任务产物与开题」节（`execution-standards.md` 增补「四、提示词任务产物与开题」）——默认不建题、落 Pack 产物根必须先开题，未开题禁止在 `design-docs/` 建产物 | 已落地 |
| 2026-08-31 | 跑批收尾自动补契约：`bh-batch-topic-lib` 新增 `listTopicDirs` / `backfillRunCreatedTopics`，运行结束后对本次新建且缺契约的题目录自动补最小 `task-topic.md` + `topic-progress.md`（`system_ids` 留空待核对）；runner 运行前快照、finally 补契约 | 已落地 |
| 2026-09-01 | 研发任务“未开题”告警去误展示（`specs/2026-09-01-未开题告警去误展示-修复.md`）：`contract_ok` 拆出 `contract_missing`（契约文件是否真缺失）与 `contract_errors`（校验错误明细）；详情页仅文件缺失才提示「未开题」，契约存在但校验失败（T03/T04/T05/T08）按具体错误展示；`resolveTopic` fallback 与列表统一走 `checkTopic`；顺带修复 `opencode/restart`·`/stop` 接口 `opencodeCompat` 未定义 500 | 已落地 |
| 2026-09-02 | 未开题/校验告警误展示收口（同 spec 根因补充）：根因实为 `PackTopicDetail.vue` 用 snake_case（`contract_ok`）读 API 的 camelCase 字段（`contractOk`）→ 恒 false 恒误报；前端改读 camelCase 并兼容 snake，重建前端重启控制台后 16 个题目录全部不再弹契约告警 | 已落地 |
| 2026-09-02 | Pack 定时任务自动开题绑定不变量（`specs/2026-09-02-Pack定时任务自动开题绑定-修复.md`）：workflow 未填研发Id 时无论是否选业务系统都自动 `initTopic` 并绑定 topicId（题名=任务名称）；修复 `upsertJob` 误读 `created.task_id`（应读 `created.meta.task_id`）导致的 J10 + 孤儿题；自动开题失败/校验失败回滚；`initTopic` 返回补顶层 `task_id`；UI 文案对齐 | 已落地 |
| 2026-09-03 | 开题系统可选 + 弹窗提速（`specs/2026-09-03-开题系统可选与弹窗提速-设计.md`）：`system_ids` 只帮助启动收敛，不强制回填，实际范围以当前 Pack 最终设计/交付产物为准；空系统可开题、跑批且不阻塞 bh-dev-assist 开工；宿主直弹探测改为 350ms 总预算与明确不支持进程级缓存 | 已落地 |
| 2026-09-03 | 开题任务名同步 OpenCode 会话名（`specs/2026-09-03-开题任务名同步OpenCode会话名-设计.md`）：新开题成功后以原始任务名更新当前 session 标题；SDK 优先、HTTP 兼容兜底，失败不阻断开题 | 已落地 |
| 2026-09-08 | 离线升级冲突详情加固 + apply-update 包根自包含（`specs/2026-08-26-底座离线分发增量合并-设计.md` §14.6）：① 整文件对比的 Myers diff 先剔公共前后缀、中段超预算（2000 行）或出错即降级返回空（前端回落冲突块视图），消除大文件全量 diff 的 OOM/卡死（实测 6000 行全改写曾 4GB 堆 OOM）；② 手工冲突本地/新版预览读取加 try/catch + 32MB 上限；③ 冲突详情接口 catch 落服务端日志（含 rel+stack）；④ 修复 `apply-update.mjs` 顶层依赖 `.opencode/lib` 相对路径错误（原解析到 `tools/.opencode` 不存在 → 工具加载即崩），并把两个无依赖模块随发布包根分发，保证「旧底座发布包根引导」场景可用；前端无 diff 提示文案改准确 | 已落地 |
| 2026-09-08 | 定时任务到点自动开启链接（全局策略，直接改码未留独立 spec）：live 实连模式下调度器每 tick 先判「到点/可执行工作」（trigger-queue · cron due · 重试候选）——闸门因 opencode 关闭（含用户手动「关闭链接」）或未拉起不放行时，自动触发「开启链接」（`openOpencodeForRun` = restartManagedOpencode + probe，等价顶栏按钮）后再执行；无到点工作则不开链接、不误报阻塞；自动开仍失败才 `opencodeBlocked` 并给出失败原因；`opencode-managed-lib` 新增 `canAutoOpenManagedOpencode` 归属守卫（仅托管持有方或链接显式关闭时允许代拉，只读探测方/独立脚本不重复 spawn）；控制台手动「立即跑/跑题」503 闸门同策略先自动开一次；验收 `verification/scripts/test-scheduler-auto-open-link.mjs` 15 项 | 已落地 |
| 2026-09-09 | token 观测口径修订：公司 40M 改为外部额度接口事实（总额/已用/剩余/重置时间），blend-heart 本地账本只统计 Pack/任务/流程节点/底座优化消耗；两者页面、API、导出分开，额度异常不阻塞本地实验；页面与本地协议已迁移，待接入公司 quota-provider | 设计与页面已修订 |
| 2026-09-09 | token 监测旁路收口：OpenCode AssistantMessage usage 作为实际运行事实；底座提示词只记 `basePromptReference`；新增有界异步 writer、队列健康快照、同 session/message 合并和 fail-open 熔断，控制台拆开实际 usage 与底座参考值 | 已落地；token/控制台验收通过，完整业务夹具仍有既有缺失 |
| 2026-09-10 | 可执行消息一次性任务收口改用现有配置（直接改码未留独立 spec）：接受生成的任务用 `schedule: * * * * *` + `runAt=接受+10分钟` + `runOnce: true` + 现成的 `completionCheck.closeJobOnSuccess: true`（= 任务编辑页「成功后关闭任务」），到点由 `runAt` 控、起跑后关闭；不再新造字段、不动调度器底层；通知中心移除「立即执行」按钮（仅保留接受/拒绝）；任务列表一次性任务显示「一次性 · 时间」；消息通知可跳转关联任务；归档脚本默认每类保留 100 条（原默认 5 条导致执行历史数分钟内被清走） | 已落地 |
| 2026-09-10 | 控制台「我的任务 / 历史执行」工作分类筛选去特殊逻辑改通用：进入默认不选任何类型 = 全查（不再默认排除「系统运维」），父类勾选直接按类型树匹配、去掉子类自动展开；「我的任务」中系统运维类任务稳定排在最后 | 已落地 |
| 2026-09-10 | 会话命名按任务 ID 与执行编号（`specs/2026-09-10-会话命名按任务ID与执行编号-设计.md`）：人工开题 / 续跑（`/bh-start-topic`）会话名改为该题 `task_id`（取代 2026-09-03 的题名）；定时任务跑批会话名改为执行编号 `runId`（首建/自动补建会话一致，`postUserMessage` 新增可选 `title`）；控制台执行历史列表/详情页执行编号支持一键复制；两列表顶部说明折叠改一行同行告知 | 已落地 |
| 2026-09-11 | 删除 `active_pack`，技能/上下文/能力按题解析（`specs/2026-09-11-删除active-pack按题解析-设计.md`）：`control/pack-load.yaml` 不再有 `active_pack`（只留 `disabled_packs`）；新增 `writeSessionLoadHandoff`/`readSessionLoadHandoff`/`resolveSessionPack`，开题/续跑把该题 Pack 落到 `.opencode/bh-session-load.json`，`resolveEffectiveLoadResult`（runtime-load → 交接 → guide）供 config 钩子挂 skills；`resolveLoadResult` auto→guide；删 `checkTopic` 的 `expectActive`/T06；`weak_continuation` default 修正 false；`create-runtime` 全按会话（`bh_runtime_*` 常驻 + `tool.execute.before` 按会话放行；proximity/compaction/弱催办按会话判定）；旧 `readActivePack`/`resolveMount`/`writeUserActivePack` 保留为交接语义 shim | 已落地 |
| 2026-09-11 | 系统运维类任务/模板随离线升级包分发并强制覆盖（`specs/2026-09-09-模板与任务管理范围-设计.md` §8）：`make-release` 按 `type=system-maintenance` 收集 `maintenance_jobs`；`apply-update` 对系统运维类任务按任务整体强制覆盖（仅保留本机 `disableAudit`）、对系统运维类模板按模板 ID 强制覆盖，其余维护任务/模板仍三方合并，管理范围沿用任务自带；`platform-templates.yaml` 同步调度 | 已落地 |
| 2026-09-11 | 自动归档纳入观测事件（直接改码）：`bh-batch-archive-lib` 新增 `archiveEvents`，把 `control/observability/events.jsonl` 中超 `KEEP_EVENT_DAYS`（默认 30 天）的事件按月归档到 `../archives/observability/YYYY/MM/events.jsonl`，活动文件只留近期事件；`dailySummary` 同步回读当月归档，历史日报查询不受影响；归档任务 `archive-runs.mjs` 汇报 `archivedEvents/keptEvents` | 已落地 |
| 2026-09-24 | 跑批任务真源拆分：系统运维类 / 用户任务（`specs/2026-09-24-jobs-store-split-设计.md`）：`control/batch/jobs.yaml` 只留**系统运维类**任务（工作类型属于「系统运维」类型树 ∪ `visibility=maintenance` ∪ 显式底座范围），仍随离线升级包按任务 ID 强制覆盖、只保留 `disableAudit`；**用户任务**真源移到用户目录 `~\.config\blend-heart\control\batch\jobs.yaml`（project_map 模式，不入 Git，模板 `config/user-jobs.yaml.example`）。`bh-batch-jobs-lib` 并集读、按归属路由写（同 id 搬家保证唯一）、`writeJobsDoc` 按归属分流；`migrateJobStores()` 幂等存量迁移，由 `bh-console-api` 启动与 `apply-update` 收尾**显式调用**（读路径无副作用，实现期曾因自动迁移丢过一条任务，见 spec §5.1）；归属判定唯一真源 `isSystemOpsJob()`（前端改读 API 的 `store`/`systemOps` 字段，不再复刻）；`make-release`/`apply-update` 去硬编码改走共享库、按新谓词强制覆盖；新增纯类型树库 `bh-work-type-tree-lib.js` 解开循环依赖 | 已落地 |
| 2026-12-15 | 需求中心复刻（固定假数据，`specs/2026-12-15-需求中心复刻-固定假数据-设计.md`）：新增侧栏「研发 → 需求中心」、列表页 `/requirements`（版本分组、我的/团队、刷新/同步演示控件）与详情页 `/requirements/:team/:id`（需求级流程 + 多 R 任务）；新增固定假数据模块 `tools/bh-console-api/requirements-mock-data.mjs` 与 API `GET /api/v1/requirements`、`GET /api/v1/requirements/:team/:requirementId`；P674780 固定挂 10 个 R 任务，不接内网、不写真实数据 | 已落地 |
| 2026-12-15 | 控制台菜单排布还原（`specs/2026-12-15-控制台菜单排布-复刻.md`）：研发组置入需求中心、流程编排（编排模板/编排实例）、研发任务（开题向导/任务列表）、执行调度（原定时任务）；总览新增打开 OC；设置新增日志（运行日志）；任务列表复用 `/pack/topics`，流程编排/开题向导/日志仅还原菜单并落占位页 | 已落地 |
| 2026-12-15 | 功能合并 skill（`specs/2026-12-15-功能合并skill-设计.md`）：`skills/global/bh-feature-merge/` 提供外网→公司合并引擎 `scripts/sync-merge.mjs`——外网基线快照 + 机械三方合并初稿；输出 `changes.diff`/`company.diff`/`semanticReview`，两边都改过的文件由模型做语义合并并写 `merge-proposal.md` 给用户确认；apply 强制 `--accept-plan`，删除/接口移除/敏感/依赖另有门禁；apply 备份+rollback、测试通过后 finalize 更新基线；支持 full/partial/`--include` 分批；旧基线丢失时可用当前外网重建新起点，或用 `--port` + 功能前/后快照做单功能移植（不更新主基线）；随技能携带 node-diff3，无网络依赖；旧合并包 A/B 流程保留；引擎验收 `test-feature-merge-sync.mjs` 通过 | 已落地 |

## 2026-12-16 UI 主题

`bh-web/src/ui/theme/` 集中三套视觉预设、界面偏好和 Element Plus 适配。控制台、融融及浮窗、流程编排共享全局主题，默认智能工作台。见 [主题配置设计](specs/2026-12-16-UI主题配置-设计.md)。

## 工作流专项验收 · 2026-12-16

Web / 技能 → 本机工作流 API → agentic-workflow/workflow → 任务调度、Pack、会话、本地消息、交付归档。融融可转交需求。详见[验收与交接](specs/2026-12-16-BH工作流编排-验收与交接.md)。

## 统一执行与验收 · 2026-12-18

周期调度按触发时配置补跑。普通任务与工作流共享程序规则，分别管理业务状态。Pack 声明阶段、发起参数和交接来源，模板按节点引用产物。详见[落地核对](specs/2026-12-17-BH统一执行与验收-落地核对.md)。
