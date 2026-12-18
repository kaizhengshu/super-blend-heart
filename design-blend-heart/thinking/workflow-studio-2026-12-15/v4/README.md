# 融核工作流 V4

先看 [三轮走查与实施顺序](execution-plan.md)，或直接打开 [十节点并行演练](http://127.0.0.1:18877/#run/1048)。点击「演练场景」可以从白天评审、并行冲突、需求回退等位置开始。

[离线单文件](../studio-v4-offline.html) 可单独带走。打开后直接看到已批准、正在夜间并行执行的十节点需求。所有演练、个人副本和候选版本都在当前浏览器内。在不同文件、端口和浏览器打开时，各自的状态可能不同。只使用演示数据，避免输入密钥和未脱敏的业务信息。

[本机预览](../open-v4.cmd) 使用已有 Node，在浏览器中打开 [BH 工作台](http://127.0.0.1:18877/)。工作台先核对本机 BH 服务与工作区，随后按可用接口读取真实记录。按 Ctrl+C 只停止本次启动的预览服务。离线单文件可查看接入说明，不能读取本机记录。

| 想做什么 | 入口和边界 |
| --- | --- |
| 找已有任务、读真实文件 | **BH 工作台 → 研发任务 → 本题产物**。按题号读取原题目录和 Pack 输出目录。工作台只读，不启用模块、注册作业、触发派工或发送模型消息 |
| 设计、试跑和改流程 | **从模板发起**。使用浏览器里的示例和个人模板。演练关联视图中的产物、研发任务和定时任务均为模拟 |
| 给已有批次会话留言 | **本机会话**。这是单独的真实操作入口。发送前核对目标并二次确认，消息可能触发工具调用。模拟会话不会自动关联到真实会话 |

详见[本机读取与后续接入路线](live-integration-design.md)。工作台读不到某项时，在「接入核对」查看原因。编排接口返回 404 表示未启用或当前版本未提供，其他可用列表仍可查看。

[BH 接入与设计复核](BH-design-review.md) 说明各模块的真实能力、演练边界、异常处理与验证依据。[工作流技能](bh-flow/SKILL.md) 提供可运行的只读 CLI。V4.2 用独立存储保留旧演练，首次使用继承原个人模板与发布信息，旧运行不自动补造证据。

[专业架构图](../architecture.html) 可缩放、查看模块职责，并下载 SVG 或高清 PNG。原图见 [SVG](../architecture.svg)，由 [生成脚本](build-architecture.mjs) 绘制。默认画布占满工作区，点击节点再展开右侧详情，关闭后恢复全图。

[需求对照表](requirements-map.md) 汇总本轮全部讨论。[节点协议与快速流式展示](session-runtime-design.md) 说明状态判定、消息投递与会话损坏恢复。[输出目录方案](output-layout-design.md) 说明 BH 外层的统一输出根与既有 Pack 的兼容。

[文件输入与节点设计](input-and-node-design.md) 说明目录导入、执行要求与预设引用。[本地消息接入与合并说明](company-message-merge.md) 明确内外网均复用 BH 本地消息池。DEMO 的浏览器提醒独立演练，正式工作流事件写入和详情跳转仍待接入，通知已读不代表节点批准。

## 自主执行

在「标准研发流程」中打开「后端开发 → 调整节点」，勾选「自主执行，不主动提问」。新建的标准演练默认给夜间模型节点开启此项，旧运行保留原配置。个人模板可逐节点调整，流程助手也能接受“方案设计开启自主执行”。独立的人工确认、设计确认、AI 复核仍按节点设置执行。

在已开启的运行节点选择「模拟异常」，可演示「模型报完成，但验收环境缺失」和「模型仍在等人回答」。两种结果都不会放行。失败记录保留原因，补齐前提后可重试。此处验证配置和模拟回执，不会启动模型。

## 原型与访谈结论的差异

[多节点循环交互示意](../loop-scope.html) 单独演示整段重跑、AI 判断、人工选择三种策略。主 DEMO 仍采用原有双节点循环。正式目标见[开发规格](../../../specs/2026-12-16-BH工作流编排-开发规格.md)。

本页描述当前可操作的原型。后续目标以[访谈后的验收要求](execution-plan.md#设计访谈后的验收要求)为准。原型的「立即检查并推进」仍遵守时间窗。单次提前执行、按作者授权默认 AI 代批、用户自选重审及重跑范围需要后续接入。

## 推荐体验

| 从哪里开始 | 操作与观察 |
| --- | --- |
| 本机首页 → BH 工作台 | 在「研发任务」打开本题产物。核对编号与文件所属目录，再看「执行历史」。点「刷新记录」查看最新数据 |
| 离线首页或最近运行 | 点「自动演示」。三个分支交回结果后联调，首轮验收失败，修复后复验并交付。点「回放」拖动查看任一快照，不触发执行 |
| 演练场景 | 选择白天评审。退回时要说明原因，确认后快进至 20:00。也可以从模拟时钟跳到次晨，观察跨夜时段判定 |
| 流程助手 | 输入 `/bh-flow 循环验收 保留历史接口`。可按模板名或编号选用，直接写需求会选公司标准模板。技能语法仅供演练，未安装到真实宿主 |
| Matt 三阶段 | 演练场景 → Matt。交回设计、退回一次、重新确认，再交回实现与单测。题号、会话、工作分支不变。设计批准不等于整体交付 |
| 演练关联视图 → 研发任务 | 按需求号查看运行。打开已开题但未派工的节点，再比较已执行的节点。点派工记录可进入对应作业 |
| 演练关联视图 → 定时任务 | 进入白天评审示例并批准，再去定时任务看 20:00 窗口和 21:00 入口。试算补唤醒，或模拟外部改时后恢复、预览采纳 |
| 交接规则 | 演练单位冲突，选择“件”并写决定依据，只重跑后端。再体验另一位 AI 复核与人工确认 |
| 流程助手修改 | 尝试“后端开发详细设计后加人工确认，回归验收开启 AI 复核”，预览、继续修改或应用到个人草稿 |
| 模板库 → 新建个人模板 | 试试「先调研，白天确认方案，夜间并行开发，最多 2 轮循环验收」。关键词起草后可更改 Pack、角色、时段、分支和轮数，再选择保存并运行 |
| 运行中的节点 | 点「调整节点」，查看哪些结果会失效。修改执行正文会解除该节点的公共引用。只改时段、人工确认和环境仍会跟随验证版本 |
| 从模板发起 → 导入文件或文件夹 | 可先使用示例资料包，选择主需求、执行要求与参考资料，预览后应用。长文本不进入运行记录，运行锁定文件引用与 SHA-256 |
| 从模板发起 → 执行要求 | 本次补充提示词会进入运行输入。只填此项不会产生个人副本。修改节点指令时才需要调整模板或运行副本 |
| 人工节点 | 调整负责人、核对清单与凭据要求，查看上游依据，勾选后确认或填写退回意见。没有 Pack、环境或模型配置 |
| 产物中心 | 从左侧进入，跨需求和运行筛选文档、代码与测试。历史、冲突、未通过与预期未交项分开呈现 |
| 右上消息图标 | 工作台打开 BH 原消息中心。演练页显示本地待办和未读数，已读不批准。桌面提醒由用户主动开启 |
| 会话 | 选失败可重试，超时则先核对。模拟会话保留补充信息，不会替代验收和人工确认 |
| 更多 → 偏差报告与恢复 | 报告并暂停后续派工，预览影响与核对外部副作用，人工批准局部重做，或建立新需求版本和新运行。记录与旧运行可追溯 |
| 更多 → 节点异常与会话恢复 | 独立演练断流、问题等待、技术重试、偏离和 session 损坏。显式核对现场后模拟迁移，旧回执隔离 |
| [流程产物](http://127.0.0.1:18877/#delivery/1048) | 从演练记录、研发任务或产物中心按运行打开。左侧选择产物，右侧看示例正文、验收与复核、来源与历史。旧尝试不计入当前交付 |
| 合看真实开题文件 | 在 BH 工作台的研发任务中勾选多题，点击「合并查看产物」。编排实例接口可用时可从实例按节点作业编号关联题号。手选不会绑定流程，目录文件仍需核验归属 |
| 模拟完成旁的更多操作 | 试交旧报告、缺失报告或中断环境。失败时打开输入与产物核对证据，再单独重试 |
| 公共节点 | 为回归验收补充要求，注入旧报告误放行，观察验证拦截。恢复正常后测试并复核发布。对比新计划与历史运行中的版本 |

## 手动执行与返工

普通独立定时任务沿用 BH 已有的“立即执行”，额外触发本次执行，不默认改动周期计划。一次性任务需留意未来计划是否仍会执行；当前主线手动触发并不自动消费未来计划，受理也不代表已经开跑。

工作流定时入口提供“立即检查并推进”。演练只检查选中的运行，不绕过依赖、人工确认、环境、时间窗、暂停或待审变更，正在执行的节点不会重复启动。检查结果会说明新增派工数或无法推进的原因。真实接入仍需修复定向唤醒与请求去重，工作台保持只读。

回退或带意见重试只填写“修改意见”，可以展开补充必须保留的内容和验收要求，提交前预览返工说明。说明锁定在目标节点本次尝试的输入中，旧回执不能替代本轮结果。故障快速重试无需编写新原因；已有退回意见会带入新的重试。原验收条件保留，改需求或验收定义应走相应变更。

不设置独立的“变更原因”输入。调整节点时直接修改具体字段，系统自动记录前后差异；返工意见和尝试历史也自动留存。界面明确显示“未向模型发送”，本轮实现仍是演练，正式投递、回执及版本核对尚待接入。直接聊天不代替节点审批。

## 浏览器内如何推进演练

```mermaid
flowchart LR
  A[工作流技能与页面] --> B[模板和参数]
  C[手工与流程助手草稿] --> B
  D[公共节点版本] -->|启动时解析| E[独立运行快照]
  B --> E
  E --> F[调度器]
  F --> G{依赖、时段与环境}
  G -->|未满足| H[等待或复检]
  H --> F
  G -->|满足| I[执行器与人工节点]
  I --> J[独立证据核验]
  J -->|未通过| K[重试或限次修复]
  K --> F
  J -->|按配置确认| L[交付或下一步]
  F --> M[状态、日志、回放]
  M --> N[流程助手解释与融融提醒]
```

公司模板只提供固定结构，编辑时产生个人定义。新建运行时将已发布节点的执行要求、验收规则和版本解析进快照。已有运行不会因模板发布改变。运行内改动先列出影响范围，撤回的是证据，不能撤销已经发生的代码、数据库或发布操作。

- **结构** 支持顺序步骤、并行分支全部汇合、检查与修复组成的限次循环。并行每支一个节点，可串联多个组。暂不支持任意交叉连线或嵌套控制流。
- **调度** 只调度第一个未结束步骤。时间按北京时间的模拟分钟数计算，窗口包含开始、不含结束，跨午夜可用。已启动任务不被强制终止。暂停和关闭页面期间没有后台执行。
- **失败** 技术故障只重试失败节点。业务验收不通过才消耗循环轮次。上限后由人决定追加或终止，编辑和回退不能绕过授权。回退并行节点保留其他分支。外部副作用的幂等和补偿需由真实执行器实现。
- **验证** 运行与公共节点验证共用运行号、节点、尝试、版本、产物名称和证据有效性检查。样例证明的是状态转移与证据归属逻辑，无法证明提示词语义、目标代码质量或真实环境已就绪。
- **追溯** 每个尝试拥有独立模拟会话。日志记录事件，回放保留最近 120 个可视快照。回放不参与调度。检测到其他页更新时会阻止旧页继续保存，未提供跨用户共享或服务端并发事务。

## 代码与主线边界

| 模块 | 职责 |
| --- | --- |
| [engine.js](engine.js) | 纯状态转换、依赖与时段、证据核验、失效范围和可视快照，不读 DOM |
| [model.js](model.js) | 公共目录、引用解析、个人模板、示例与本地存储 |
| [studio.js](studio.js) · [assistant.js](assistant.js) | 导航、参数预览、公共弹窗与模拟技能 |
| [library.js](library.js) · [designer.js](designer.js) | 模板缩略图、草稿、结构操作、共享节点表单 |
| [run.js](run.js) · [graph.js](graph.js) | 当前操作、验收与交付、图布局、缩放及回放 |
| [policy.js](policy.js) · [topics.js](topics.js) · [batch.js](batch.js) | Matt 阶段与按需审核、研发任务、定时任务和唤醒推演 |
| [assistant-edit.js](assistant-edit.js) · [flow.mjs](bh-flow/scripts/flow.mjs) | 生成个人变更、基线校验和隔离试跑 |
| [quality.js](quality.js) | 候选版隔离验证、引用影响、发布与恢复 |
| [live-bh.js](live-bh.js) · [bh-read.mjs](../bh-read.mjs) | 真实记录与文件的只读入口，校验工作区、编号、文件归属和预览范围 |
| [sessions.js](sessions.js) · [preview.mjs](../preview.mjs) · [delivery.mjs](../delivery.mjs) | 模拟与本机会话隔离、核对工作区与尝试、发送及回执验证 |
| [bundle.mjs](bundle.mjs) | 内联离线资源、保留图标许可、核对输出一致性 |

主线已有 [SuperAgent](../../../../blend-heart/agentic-workflow/README.md)、[控制台接口](../../../../blend-heart/bh-web/src/api.js) 和 [Pack 登记](../../../../blend-heart/registry/packs.yaml)。现有 Mission 通过本机控制台与定时和研发任务合作。V4 没有启用开关、注册任务、覆盖 Pack，或修改公司版已有的任务存储。当前读取能力请看「BH 工作台 → 接入核对」，目标架构请看「架构与接入」。

正式接入须先完成[五项接入审计](real-integration-audit.md)中的适配。当前演练导出的 JSON 不能直接覆盖 Mission YAML。主线团队模板目录为 `blend-heart/agentic-workflow/templates/missions/`，个人模板默认目录为 `~/.config/blend-heart/superagent/templates/missions/`。真实业务系统按系统 ID 解析，产物跟随各 Pack 的 output，同一会话不切换 Pack。正式派工应使用持久化调度、检查点、过期回调隔离、审批权限与审计。

「本机会话」仅支持已托管、可核对目标的既有会话。兼容其他模型工具时要分别实现定位、打开、发送和核对能力。服务受理与目标会话实际收到是两个不同结果，回执未知不得自动重发。

## 开发验证

在本目录执行。浏览器测试使用开发机已有 Chrome 和 Playwright，参数可指向已有 Playwright 模块目录。打开单文件无需这些测试依赖。

`live-bh.test.mjs` 需要本机预览提供静态页面。若预览尚未运行，在另一个终端从本目录执行 `node ../preview.mjs --v4`，测试结束后按 Ctrl+C 停止。该测试只从预览服务读取页面、脚本和样式，数据接口全部使用测试替身。`bh-read.test.mjs` 和 `continuity.test.mjs` 无需启动真实 BH。

```bat
node --test engine.test.mjs input-contract.test.mjs dispatch-intent.test.mjs policy.test.mjs adversarial.test.mjs assistant-edit.test.mjs bh-flow/scripts/flow.test.mjs ../delivery.test.mjs
node --test ../bh-read.test.mjs
node build-architecture.mjs
node render-architecture.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node bundle.mjs
node bundle.mjs --check
node studio.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright --offline
node review.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright --offline
node live-bh.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node continuity.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright --offline
node node-types.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node materials.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node output-center.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node notifications.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node changes.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node artifacts.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node sessions-stream.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node recovery.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node architecture.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node topics.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright --offline
node batch.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright --offline
node manual-check.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
node rework.test.mjs ../../../../.tools/playwright-harness/node_modules/playwright
```

历史调研见 [案例对照](../workflow-review.md)。界面使用了本地内联的 Lucide 图标子集，许可见 [lucide-LICENSE.txt](lucide-LICENSE.txt)。
