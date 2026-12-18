/** 控制台文案；行为以对应 API / runner / 配置解析实现为准。 */

export const SKILL_PATH_EXAMPLE = `skills/hourly/code-wiki
skills/global/bh-skill-global-ping
skills/local/user/my-local-skill
packs/
D:/shared-skills/team-audit`;

export const batch = {
  sessionNamingHint:
    "开题 / 续跑（/bh-start-topic、/bh-resume-topic）的会话名 = 研发ID；定时任务执行的会话名 = 执行编号。",
  systemMaintenanceHint:
    "系统维护任务关闭前需确认风险；不可批量删除，单个删除也需二次确认。",
  templateEdit: {
    title: "编辑模板 · 说明",
    intro:
      "模板字段与新建定时任务一致（提示词 / Pack 任务均适用），含 cron、重试、超时、会话等默认值；不含研发Id；Pack 在点「创建」进入任务编辑时再选。保存后在列表中可创建任务实例。",
    noTopicId: "模板层不含研发Id；创建「我的任务」时再绑定具体题目。",
    namePlaceholder: "如：周五 CR 加强版",
    descPlaceholder: "简短说明用途",
    packHint: "默认 Pack 环境；创建任务时可改选。",
  },
  templateDetail: {
    title: "任务模板 · 说明",
    platform:
      "底座预置样板；点「创建」进入任务编辑页，提示词 / 调度默认值已预填；Pack 任务在任务页再选 Pack。",
    custom: "自定义模板可编辑；点「创建」用模板预填任务编辑页。",
  },
  jobEdit: {
    title: "任务说明",
    fromTemplate: "已按任务模板预填。未关联研发任务时，任务包可改；关联后跟随该研发任务。",
    workflowIntro:
        "任务包任务可以关联一个已有的研发任务，按它的进度继续推进；留空则保存时自动新建并绑定一个研发任务。提示词任务不需要关联研发任务。",
    kindLocked: "由研发任务的「加入定时」创建，任务类型不可改",
    packLocked: "已关联研发任务，任务包跟随该研发任务，不可修改",
    packSelect: "选择本次执行使用的任务包",
    packFromTemplate: "模板默认任务包；未关联研发任务时可改，关联后跟随该研发任务",
    topicIdNotFound: "研发任务不存在，请检查任务 Id，或从下拉列表选择",
    topicIdPlaceholder: "留空 = 自动新建；选择或填写 Id = 关联已有研发任务",
    topicIdHint:
        "要关联的研发任务 Id（在研发任务列表的「任务 Id」列可找到）。关联后，本任务按该任务的进度文件继续推进，任务包跟随该研发任务。留空时，保存会自动新建并绑定一个研发任务（名称 = 本任务名称）。",
    topicIdLocked: "已关联研发任务；任务包跟随该研发任务，不可修改",
    jobIdHint: "系统生成的唯一 Id，不可修改。",
    continueHint:
      "开启后，这个定时任务成为该研发任务的长期跟进任务：每次到点读取进度并继续推进；同一研发任务只能有一个长期跟进任务，成功后默认不自动关闭。关闭时按普通定时执行，任务包任务成功后默认自动关闭。此设置与是否复用会话无关。",
    supervisorHint:
      "开：执行 Agent 空闲后由融融判断是否真的做完，需要时向它问询并验收。关：不调用融融，改用「完成确认提示词」向执行 Agent 问询。默认规则和次数上限在「融融监看」页。",
    completionAskHint:
      "任务看似空闲时，系统会向执行 Agent 发送这段问询，确认它是否真的做完。「你的说明」可以修改；「系统要求」由系统维护并自动拼接。开启融融监看后改为融融自动判断，这段问询不生效。",
    closeJobOnSuccessHint:
      "开启后，成功后一律关闭任务并停止后续定时（即使已开启长期跟进也生效；开启融融监看时还须通过验收）。关闭时按默认规则：任务包任务成功后自动关闭；提示词任务与长期跟进任务保持启用。",
    promptHint:
      "执行 Agent 收到的任务正文。长期跟进研发任务时，通常写清「读取 topic-progress.md，按 next 继续」。提示词任务如需产出文件，请在正文写明路径，避免误落到 design-docs/&lt;pack&gt;/。",
    skillPathsHint: `<strong>填写规则</strong>：每行一个技能目录，相对 blend-heart 根目录或绝对路径（如 D:/shared-skills/team-audit）；行尾 # 后为注释；留空表示不加载额外技能。<br>
<strong>允许前缀</strong>：skills/global/ · skills/hourly/ · skills/local/ · skills/pack/&lt;pack-id&gt;/（整个任务包目录，建议以 / 结尾）；绝对路径不限前缀`,
    skillPathsNoPack:
      "提示词任务没有任务包环境；可在这里指定本次执行要加载的技能目录。提示词任务默认不新建研发任务；若执行后落入任务包产物目录（design-docs/&lt;pack&gt;/），系统会自动补建 task-topic.md 与 topic-progress.md。",
    timeoutHint:
      "留空表示不单独设超时（仍受运行器上限约束）。填写毫秒数后，以「本值」和「运行器上限」中较小者为准。",
    enabledHint: "关闭后不再按定时规则触发；已经排入队列的执行不受影响。",
  },
  supervisor: {
    title: "融融监看 · 说明",
    intro:
      "先选谁来盯。融融替你盯：改「遇到问题时怎么办」的可改说明；action 判断规则、JSON 返回格式与任务占位都不可改，会拼进发给融融的整段。只用问询：改发给执行 Agent 的说明，预览拼接结果。",
  },
  executionStandards: {
    title: "执行规范 · 说明",
    intro:
      "定时任务（批跑）执行 Agent 的系统级规范：由 runner/插件代码注入系统提示词，与任务绑定哪个 Agent 无关，压缩、续跑后依然有效。真源 control/batch/execution-standards.md，保存后下一轮跑批生效。",
  },
  jobList: {
    title: "我的任务 · 说明",
    intro:
      "管理定时任务：何时执行、执行什么、是否绑定某道研发题。workflow 类型在列表中显示为 pack。",
    statusRunning: "运行中",
    statusPending: "待跑",
    statusCompleted: "已完成",
    statusClosed: "已关闭",
  },
  runs: {
    title: "执行历史 · 说明",
    intro:
      "记录每次定时或手动触发的执行结果。点某行查看日志与报告；workflow 续跑失败请改 topic-progress 后再执行。",
    filterTopic: (title, count) =>
      `仅显示研发任务「${title}」的执行记录 · 共 ${count} 条`,
    filterJob: (name, count) =>
      `仅显示任务「${name}」的执行记录 · 共 ${count} 条`,
    topicFilterPlaceholder: "按研发任务筛选…",
    colRunId: "执行编号",
    colJobName: "任务名称",
    colTopicId: "研发Id",
    colStatus: "状态",
    colTrigger: "触发方式",
    colStarted: "开始时间",
    colFinished: "结束时间",
    empty: "暂无执行记录",
    triggerManual: "手动",
    triggerCron: "定时",
    statusRunning: "运行中",
    statusSuccess: "成功",
    statusFailed: "失败",
    statusIncomplete: "未完成",
    statusPendingSupervisor: "待融融验收",
    statusNeedsUser: "待你确认",
    statusSupervisorRejected: "验收未通过",
    statusSupervisorExhausted: "验收轮次用尽",
  },
  runDetail: {
    failWorkflowContinue:
      "执行失败：请先在研发任务详情里更新「接下来做什么」，再回到「我的任务」点立即执行。",
    failGeneric: "执行失败，请查看下方日志与 error。",
    fail:
      "执行失败：请先在研发任务详情里更新「接下来做什么」，再回到「我的任务」点立即执行。",
    running: "正在执行，请稍后再刷新查看结果。",
    pendingSupervisor: "执行 Agent 已明确完成，等待融融验收。任务暂不关闭。",
    needsUser: "融融无法代决，请查看下方对话留痕中的待确认项。",
    noReport: "本次没有投递存档。",
    jobDetail: "任务详情",
    labelRunId: "执行编号",
    labelJobName: "任务名称",
    labelStatus: "状态",
    labelTrigger: "触发方式",
    labelStarted: "开始时间",
    labelFinished: "结束时间",
    labelLog: "日志",
    labelReport: "融融报告",
    labelDialogue: "双 AI 对话",
    labelDelivery: "投递存档",
    deliveryHint: "本场执行的投递回执（按 run 存档；进行中可能暂无）",
    empty: "无",
    cancelRun: "取消执行",
    liveLog: "实时日志",
    liveReplies: "实时 Agent 回复",
    liveRepliesHint: "实时读取执行 Agent 的会话回复；执行中自动刷新，结束后保留最终内容。",
    liveConnected: "实时连接中",
    liveEmpty: "暂无回复（执行中会自动出现）",
    liveNoSession: "本次运行没有关联会话（stub 或记录未含 sessionId）",
    liveStreamUnavailable:
      "实时回复接口不可用：当前控制台是旧进程，请重启 bh-console-api 后再试。",
    liveRoleUser: "用户",
    liveRoleAgent: "Agent",
    liveTools: "工具",
    triggerManual: "手动",
    triggerCron: "定时",
    stubRun:
      "本次为模拟执行（stub）：只写日志，未调用 OpenCode Agent，不会产生业务产物。实连是默认模式，重启 API（不设 BH_BATCH_STUB）即可恢复。",
    opencodeError:
      "OpenCode 连接失败导致本次跑批失败；错误已写入下方日志与 Run 记录的 error 字段。",
  },
  runnerStatus: {
    stubTag: "模拟 stub · 未连 OpenCode",
    opencodeOk: "OpenCode 可用",
    opencodeDown: (url, err) =>
      `OpenCode 不可用（${url}${err ? `：${err}` : ""}）— 融融对话和定时跑批都暂停`,
    opencodeBlockRun: "OpenCode 未就绪，本次未入队、未执行",
    recheckButton: "重新检测",
    detailButton: "详情",
    statusConnected: "OpenCode 已连接",
    statusDisconnected: "OpenCode 未连接",
    statusStub: "OpenCode 模拟",
    statusChecking: "检测中…",
    statusStarting: "正在开启…",
    statusStopping: "正在关闭…",
    actionStop: "关闭链接",
    actionStart: "开启链接",
    actionCheck: "检测状态",
    chipManagedLabel: "控制台托管",
    startClientButton: "开启链接",
    popoverSharedHint: "融融对话和定时跑批共用这一条 OpenCode 链接。",
    popoverStubIntro:
      "当前为 stub 模拟：不调用 OpenCode。实连是默认模式，设 BH_BATCH_STUB=0（或不设）后重启 API 即可。",
    popoverStubSwitch: "当前 stub 由 BH_BATCH_STUB=1 显式开启；设 BH_BATCH_STUB=0 后重启 Console API（如 tools/bh-console-api/start-live.bat）",
  },
  fields: {
    session:
      "会话方式决定每次执行复用哪条 OpenCode 对话：每次新开 = 每次都新建对话；复用固定会话 = 在同一条对话里续发消息，并记住下方的会话 Id（会话失效时自动新建并写回）。研发任务进度始终从 task-topic.md / topic-progress.md 读取，与是否复用会话无关。长期跟进研发任务时建议选「每次新开对话」。",
    sessionIdPlaceholder: "留空 = 第一次执行时自动创建并写回",
    sessionNew: "每次新开对话",
    sessionBind: "复用固定会话",
  },
};
export const topic = {
  list: {
    title: "研发任务 · 说明",
    intro:
      "点击行进入详情；定时续跑列仅显示状态，加入/查看定时与执行历史在详情顶栏操作。",
    timerTooltip:
      "未配置：详情顶栏可「加入定时」；已配置：已有 continue 续跑任务；有跑批记录：本题曾触发 Run。",
    searchPlaceholder: "搜索任务名、任务 Id…",
  },
  detail: {
    ssot: "开题底座 SSOT：task-topic.md（契约）+ topic-progress.md（续跑账本）。",
  },
  progress: {
    summaryHint: "填什么：当前进展摘要，Agent 续跑时快速了解做到哪。",
    nextHint: "填什么：下一刀具体动作；失败后续跑时优先改此项。",
    nativeHintWhat:
      "填什么：续跑时 Agent 按需 read 的 Pack 产出文档路径（须出现在左侧「Pack 产出」树中；宿主 write/edit 钩子也会写入此处）。",
    nativeHintFormat: "格式：每行一条实际产物路径；保存时解析为绝对路径，可从本题产物中选择。",
    nativeHintEmpty:
      "无 Pack 产出时可留空；有 spec/plan 后补 1～3 条最常续跑要读的即可。",
    nativeHintPathsLabel: "本题可选路径",
  },
};

export const config = {
  load: {
    title: "pack-load · 说明",
    intro: "pack-load：维护禁用的工作方式；当前会话的 Pack 由题目绑定。",
    disabledPacks: "勾选后该 Pack 不会出现在开题选项；保存会更新禁用名单。",
  },
  packs: {
    title: "工作方式 · 说明",
    intro: "开题时可选的工作方式（Pack）；点详情 › 能力详情按能力开关并改配置。",
    capListIntro: "平台 default 与 Pack 挂载均可编辑；Pack 显式值覆盖 default。实际运行 = 合并结果。点行进入覆盖配置。",
    docIndexIntro:
      "参考文档 INDEX 是文档发现层：登记 Agent 在命中场景时可 read 的约定、地图与流程。有效表由 registry/doc-index.yaml 与 packs/<id>/doc-index.yaml 合并。",
    route: "开题编号 route_id，welcome 选项对应值",
    entry: "入口名：agent 名或 skill 路径",
    entryType: "入口类型：agent 或 skill",
    output: "题目产出根目录，相对 blend-heart",
    viewOnlyFoot: "只读 · 登记层 → registry/ · Pack 配置 → packs/<id>/ · 改完提交仓库",
  },
  skills: {
    title: "Skills · 说明",
    intro: "这里展示仓库内、Pack 和外部挂载目录中的 Skills。仓库默认挂载只读；用户可在本页追加相对或绝对路径。",
    buckets: {
      global: "global · 公共 — common_skills 的默认目录；未选 Pack 时加载，Pack 可配置排除",
      hourly: "hourly · 手动 — 目录可被挂载；是否进入会话取决于 common_skills / pack_common_skills",
      local: "local · 个人 — 本机加载，仅本机试写",
      pack: "pack · 工作方式 — 选定工作方式后随 Pack 加载",
      external: "external · 外部 — 由用户追加的绝对/相对目录；页面会显示解析后的绝对路径",
    },
  },
  platform: {
    title: "平台能力 · 说明",
    intro:
      "平台共用能力的全局 default 与参数（登记在 registry/system-capabilities.yaml）。Pack 是否挂载、覆盖配置 → 工作方式配置详情 › 能力详情。",
    diagramTitle: "能力登记关系",
    masterCaption: "登记中枢 · 能力目录真源",
    branchCaption: "登记 default，下列能力各自可挂参数或实现",
    childCaption: "能力项 · 随 registry 扩展",
    hubSubtitle: "登记 default · 挂不挂的底线",
    hubDetailIntro:
      "全平台共用能力登记真源；Pack 在 packs/<id>/system-capabilities.yaml 显式 true/false 覆盖 default。",
    capDetails: {
      proximity_agents: {
        intro:
          "读/改文件后自动注入邻近 AGENTS.md。无 control/ 参数字段；registry default 与各 Pack 是否挂载见下方。",
        defaultLine: (on) =>
          `registry 平台 default：<strong>${on ? "开" : "关"}</strong>。实现：<code>bh-agents-proximity.js</code>，由 <code>tool.execute.after</code> 挂载。`,
        sections: [
          {
            title: "读什么",
            html:
              "磁盘上的 <code>AGENTS.md</code> — 子目录或业务仓里的协作约定；不是聊天记忆，而是离当前文件最近的那份规范。",
          },
          {
            title: "什么时候触发",
            text:
              "Agent 用工具碰到具体文件之后（read / edit / write / apply_patch 等），从参数或返回里取路径，再去找邻近规范。",
          },
          {
            title: "怎么找（向上最近）",
            text:
              "以刚被触及的文件所在目录为起点，向上找 AGENTS.md（最多 40 层，到工作区根停止）；命中第一份即「就近」。",
            example: `工具读了 mallgoods/src/service/OrderService.java
  → mallgoods/src/service/AGENTS.md     （有则用它）
  → mallgoods/src/AGENTS.md
  → mallgoods/AGENTS.md                 （常见：业务仓根约定）
  → … 继续向上 …
  → 工作区根/父目录（停止）`,
          },
          {
            title: "跳过与边界",
            text:
              "跳过 blend-heart/AGENTS.md；路径须在 workspace 或 blend-heart 下；同一会话同一路径只注入一次；正文超约 6000 字截断。",
          },
          {
            title: "Agent 看到什么",
            text:
              "内容追加在本次 tool 返回末尾，带标记 [bh-dev-runtime] 邻近 AGENTS.md 和相对路径。",
          },
        ],
        packHint:
          "改 registry default 走 PR；Pack 是否挂载写 <code>packs/&lt;id&gt;/system-capabilities.yaml</code> → capabilities.proximity_agents",
      },
    },
  },
  systems: {
    title: "业务系统登记 · 说明",
    intro:
      "本机业务系统映射，默认保存在用户目录 project_map.md。开题可暂不选系统；填写的 system_ids 须已登记。相对路径以 blend-heart 为基准，保存不验证仓库实际存在。",
    fileHint: "默认写入 ~\\.config\\blend-heart\\project_map.md；设置 BH_CONFIG_HOME 时使用该配置目录。",
    addButton: "新增系统",
    importButton: "一键导入目录",
    importTitle: "一键导入系统目录",
    importIntro: "填写一个本机绝对目录，它下面的每个一级子文件夹都会识别为一个项目。系统 ID 由文件夹名生成，可在预览中修改后全选或部分导入。",
    sourcePathLabel: "绝对目录",
    sourcePathPlaceholder: "如：D:/work/all-projects",
    sourcePathHint: "例如 A 目录下有 B、C、D 三个文件夹，将生成系统 ID b/c/d；分析后可以逐项修改 ID，不会修改实际文件夹。",
    importConfirm: "开始导入",
    addTitle: "新增系统",
    editTitle: "编辑系统",
    idLabel: "系统 ID",
    idHint: "小写字母开头，仅含小写字母、数字、中划线；改名只更新登记，不改写既有题目的系统 ID",
    idPlaceholder: "如：mallgoods",
    pathLabel: "路径",
    pathHint: "可填绝对路径或相对 blend-heart 的路径；请确认对应目录真实存在",
    pathPlaceholder: "如：D:/work/mallgoods",
    guideLabel: "探索指南",
    guideHint: "可选；探索文档路径，建议填绝对路径，没有可留空",
    guidePlaceholder: "如：D:/work/mallgoods/docs/explore.md",
    saveButton: "保存",
    cancelButton: "取消",
    colId: "系统 ID",
    colPath: "路径",
    colGuide: "探索指南",
    colActions: "操作",
    actionEdit: "编辑",
    actionDelete: "删除",
    empty: "暂无登记系统，可一键导入目录或手动新增",
    saved: "已保存到用户目录 project_map.md",
    deleted: "已删除",
    deleteConfirmTitle: "删除系统",
    deleteConfirmMessage: (id) =>
      `确定删除系统「${id}」？删除后开题与研发任务将不再识别该系统。`,
    deleteOk: "删除",
    deleteCancel: "取消",
  },
  doctor: {
    title: "健康检查 · 说明",
    intro: "bh-doctor 检查底座配置与路径；读取旧配置时可能触发用户目录迁移。请按具体诊断处理。",
  },
  env: {
    title: "本机工具环境 · 说明",
    intro:
      "声明本机 mvn、JAVA_HOME 与本地数据库连接能力，保存后自动生成提示词，让执行 Agent 与融融对环境边界有统一认知。",
    saveHint: "默认保存到 ~\\.config\\blend-heart\\local-env.yaml（BH_CONFIG_HOME 可覆盖目录），并更新 system-nudge.md 的环境块。数据库连接开关仅记录声明，连接方式由业务系统决定。",
    probeHint: "填写 mvn 或 JAVA_HOME 路径后失焦即可检查；Windows 下 / 和 \\ 均可使用。保存时会再次检查并更新提示词。",
    nudgeOffHint: "system_nudge 当前关闭，写入仅落盘、不注入会话。",
  },
  agentsMd: {
    title: "AGENTS.md · 说明",
    intro:
      "AGENTS.md 是会话自动加载的协作约定：工作区根那份是「控制面透镜」（分层 · 边界 · 纪律），底座那份是 blend-heart 内部规则。这里单独展示并支持修改保存。",
    saveHint:
      "保存直接覆盖磁盘上的 AGENTS.md；会话在开题时加载，修改后下一会话生效。",
    dirtyHint: "有未保存修改",
    missingHint: "文件不存在，保存后将新建。",
  },
};

export const companion = {
  title: "融融",
  intro:
    "随时聊聊，让融融记住你的偏好、跟进委托，把值得关注的事带回来。",
  chatPlaceholder: "跟融融说说今天，或者交代一件想做的事。Ctrl+Enter 发送。",
};

export const help = {
  intro:
    "控制台分做事（研发任务、定时任务）与设置（工作方式、环境与能力）。本页平铺术语与常用路径。",
  glossary: [
    {
      term: "工作方式（Pack）",
       desc: "开题时选的工作方式（当前为 chat、superpowers、mattpocock）。注册表指向各 Pack manifest；会话按题目绑定。",
    },
    {
      term: "研发任务",
      desc: "一次开题对应的工作实例，目录在 ../design-docs/；进度写在 topic-progress.md，契约在 task-topic.md。",
    },
    {
      term: "任务模板",
      desc: "预置「跑什么 + 何时跑」默认值。点创建预填我的任务；不含研发Id；Pack 在创建任务时再选。",
    },
    {
      term: "定时任务（Job）",
      desc: "何时跑、跑什么、绑哪项研发任务的规则；真源 control/batch/jobs.yaml。Pack 任务填研发Id = 续跑，留空 = 新任务。",
    },
    {
      term: "执行历史（Run）",
      desc: "定时任务某次触发的记录，可看任务报告。失败时：先改研发任务接下来做什么，再在我的任务点立即执行。",
    },
    {
      term: "融融监看",
      desc: "执行空闲后要不要问融融。规则是一段提示词，次数上限在「定时任务 → 融融监看」改。",
    },
    {
      term: "平台能力",
      desc: "三档共用能力的全局 default 与参数。Pack 是否挂载、覆盖配置 → 工作方式配置详情 › 能力详情。",
    },
  ],
};
