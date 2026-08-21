/** 文案 SSOT — 摘录自 design-blend-heart/batch-redesign/bh-console-ia-demo.html */

export const SKILL_PATH_EXAMPLE = `skills/hourly/code-wiki
skills/global/bh-skill-global-ping
skills/local/user/my-local-skill
skills/pack/bmad/`;

export const batch = {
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
    title: "编辑任务 · 说明",
    fromTemplate: "从任务模板预填；无研发Id 时可改 Pack，填写研发Id 后 Pack 随题锁定。",
    workflowIntro:
      "Pack 任务：填写研发Id = 续跑（Pack 随题）；留空 = 新任务，不绑定研发Id。提示词任务不需要研发Id。",
    kindLocked: "来自题目页续跑，不可改",
    packLocked: "只读 · 填写研发Id 续跑时，Pack 跟随题目",
    packSelect: "选择 Pack 运行环境",
    packFromTemplate: "模板默认 Pack；无研发Id 时可改，填写研发Id 后随题锁定",
    topicIdNotFound: "研发Id 不存在，请检查任务 Id 或从下拉选择",
    topicIdPlaceholder: "留空 = 新 Pack 任务；填写 = 续跑",
    topicIdHint:
      "在研发任务列表的「任务 Id」列即为研发Id（与 task-topic.md 一致）。填写研发Id → 续跑该题（Pack 跟随题目，不可改）。留空 → 新 Pack 任务，不绑定研发Id。",
    topicIdLocked: "续跑绑定；Pack 跟随题目，不可改",
    jobIdHint: "系统生成的唯一 ID，不可修改。",
    continueHint: "续跑类 workflow 须配合研发Id；定时 cron 会读 topic-progress.md 按 next 推进。",
    supervisorHint:
      "开：执行已空闲后由融融盯（问就代答，像做完了就确认）。关：用下面的问询提示词，不调用融融。盯场说明和次数上限在「定时任务 → 融融监看」。",
    closeJobOnSuccessHint:
      "默认关闭：成功后保持待跑，按 cron 反复运行。打开：成功后关闭任务（仅运行一次）；开监看时必须等 L2 通过。",
    promptHint: "发给 Agent 的正文；续跑类任务通常说明读账本与推进方式。",
    skillPathsHint: `<strong>填写规则</strong>：每行一条需加载的 Skill 目录，相对 blend-heart 根目录；行尾 # 后可写注释；留空表示不加载额外 Skill。<br>
<strong>允许前缀</strong>：skills/global/ · skills/hourly/ · skills/local/ · skills/pack/&lt;pack-id&gt;/（整包目录，建议末尾 /）`,
    skillPathsNoPack: "提示词任务无 Pack 环境；在此指定本次跑批要挂载的 Skill 目录。",
    timeoutHint: "留空或 null 表示不限制单次执行时长；填写毫秒数则超时后终止。",
    enabledHint: "关闭后 cron 不再触发；已排队 Run 不受影响。",
  },
  supervisor: {
    title: "融融监看 · 说明",
    intro:
      "先选谁来盯。融融替你盯：改「遇到问题时怎么办」的可改说明；action 判断规则、JSON 返回格式与任务占位都不可改，会拼进发给融融的整段。只用问询：改发给执行 Agent 的说明，预览拼接结果。",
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
      "本次为模拟执行（stub）：只写日志，未调用 OpenCode Agent，不会产生业务产物。实连请 BH_BATCH_STUB=0 重启 API。",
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
      "当前为 stub 模拟：不调用 OpenCode。实连请 BH_BATCH_STUB=0 重启 API。",
    popoverStubSwitch: "设置 BH_BATCH_STUB=0 后重启 Console API（如 tools/bh-console-api/start-live.ps1）",
  },
  fields: {
    session:
      "每次新建：每次 cron/立即跑都 createSession，不带 IDE 当前闲聊历史。绑定 Session：在同一会话续发消息；不等于绑定白天 IDE 正在用的 session。绑定 Session：填写则固定用该 id；留空则首次跑时创建 session，写回本任务供后续 cron 复用。",
    sessionIdPlaceholder: "留空则首次跑时自动创建并写回",
    sessionNew: "每次新建",
    sessionBind: "绑定 Session",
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
    nativeHintFormat: "格式：每行一条；一般为 ../design-docs/<pack>/<task_id>/<file>",
    nativeHintEmpty:
      "无 Pack 产出时可留空；有 spec/plan 后补 1～3 条最常续跑要读的即可。",
    nativeHintPathsLabel: "本题可选路径",
  },
};

export const config = {
  load: {
    title: "pack-load · 说明",
    intro: "pack-load：禁用不需要的流程、是否加载个人草稿技能；当前装载只读展示。",
    activePack: "由开题流程写入 active_pack；续跑时须与研发任务 pack 一致。此处只读。",
    disabledPacks: "勾选后该 Pack 不会出现在开题选项；不能禁用当前已装载 Pack。",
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
    intro: "本机已登记的 Skills；右侧展示 SKILL.md 的 name 与 description。",
    buckets: {
      global: "global · 全局 — 全局加载，开题即进会话",
      hourly: "hourly · 手动 — 不自动加载，须用户主动调用",
      local: "local · 个人 — 本机加载，仅本机试写",
      pack: "pack · 工作方式 — 选定工作方式后随 Pack 加载",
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
      "本机业务系统映射，真源 config/project_map.md（勿提交 Git）。开题与 topic 的 system_ids 须在此登记。",
  },
  doctor: {
    title: "健康检查 · 说明",
    intro: "bh-doctor 只读体检；控制台不会自动修复，请按提示在仓库中改配置。",
  },
};

export const companion = {
  title: "融融助手",
  intro:
    "问底座怎么用、题怎么开、上次跑批完没。定时任务要不要融融验收，去「定时任务 → 融融监看」。",
  chatPlaceholder: "问融融：底座怎么用、题怎么开、上次跑批完没。Ctrl+Enter 发送。",
};

export const help = {
  intro:
    "控制台分做事（研发任务、定时任务）与设置（工作方式、环境与能力）。本页平铺术语与常用路径。",
  glossary: [
    {
      term: "工作方式（Pack）",
      desc: "开题时选的方法论（如日常开发、BMAD）。登记在 registry/packs.yaml；当前装载见加载配置。",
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
