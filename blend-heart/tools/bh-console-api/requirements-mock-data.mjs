/**
 * 需求中心固定假数据。
 *
 * 只服务 BH 控制台页面开发与视觉复刻：
 * - 不读取数据库 / 文件 / 公司内网接口；
 * - 不发起真实同步，也不写回任何需求系统；
 * - 需求按版本分组，P674780 固定挂 10 个 R 任务；
 * - 人员字段一律使用角色占位（产品A / 架构A / 测试A / 研发A），不使用真实姓名。
 */

const DEMO_TEAM = Object.freeze({ id: "CTT449", name: "商城研发团队" });
const DATA_SOURCE = "a1 本地最新版本";
const LAST_SYNCED_AT = "2026/12/4 14:57:26";

const VERSION_GROUPS = [
  {
    key: "20261230",
    version: "20261230",
    versionId: "13963",
    releaseDate: "2026-12-30",
  },
  {
    key: "20261230-FYBFZ-商城平台-商城",
    version: "20261230-FYBFZ-商城平台-商城",
    versionId: "14591",
    releaseDate: "2026-12-30",
  },
];
const VERSION_GROUP_BY_KEY = new Map(VERSION_GROUPS.map((group) => [group.key, group]));

const REQUIREMENT_FLOW = {
  name: "需求开发流程",
  flowId: "rd-requirement-standard",
  status: "进行中",
  currentNode: "R01 需求分析",
  nodes: [
    { id: "R01", name: "需求分析", status: "进行中" },
    { id: "R02", name: "方案设计", status: "未开始" },
    { id: "R03", name: "开发实现", status: "未开始" },
    { id: "R04", name: "测试验证", status: "未开始" },
    { id: "R05", name: "上线发布", status: "未开始" },
  ],
};

function task(id, title, owner, system, service, options = {}) {
  return {
    id,
    title,
    a2Status: "新建",
    owner,
    system,
    service,
    designDoc: options.designDoc || null,
    processName: options.processName || "未绑定流程",
  };
}

function designDocument(title, summary) {
  return {
    title,
    updatedAt: "2026-12-04 14:52:26",
    content: `# ${title}\n\n${summary}\n\n> 当前内容为固定假数据，仅用于 BH 控制台页面开发。`,
  };
}

function requirementDocument(requirement) {
  return {
    title: `${requirement.title} · 需求文档`,
    updatedAt: "2026-12-04 14:52:26",
    content: `# ${requirement.title}\n\n- 需求编号：${requirement.id}\n- 需求状态：${requirement.status}\n- 所属版本：${requirement.version}\n\n${requirement.docSummary || "本需求沉淀需求背景、范围、排期与验收口径，供跨系统研发任务拆解使用。"}\n\n> 当前内容为固定假数据，仅用于 BH 控制台页面开发。`,
  };
}

function autoTasks(index) {
  const base = `R80${String(index).padStart(3, "0")}`;
  return [
    task(`${base}1`, "服务端接口改造", "研发A", "商品系统", "mallgoods-service"),
    task(`${base}2`, "管理端页面适配", "研发B", "商城后台管理web系统", "mallboss-http"),
  ];
}

/** 需求级别固定数据；非 P674780 的 R 任务由 autoTasks(index) 确定性补齐。 */
const RAW_REQUIREMENTS = [
  {
    id: "P675045",
    title: "【通用版权】提供客户账号开发权限配置",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230",
    domainProduct: "产品A",
    architect: "架构A",
    testOwner: "测试A",
    type: "常规",
    mine: false,
  },
  {
    id: "P673788",
    title: "【商城订单】实现商城订单分发数据平台侧全链路并发展示",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230-FYBFZ-商城平台-商城",
    domainProduct: "产品A",
    architect: "架构B",
    testOwner: "测试A",
    type: "常规",
    mine: true,
  },
  {
    id: "P674275",
    title: "实现商城微信引流链路用户中台参数透传与下游适配二期",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230-FYBFZ-商城平台-商城",
    domainProduct: "产品B",
    architect: "架构A",
    testOwner: "测试A",
    type: "常规",
    mine: false,
  },
  {
    id: "P674365",
    title: "【商城结算】积分溢价订单结算",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230-FYBFZ-商城平台-商城",
    domainProduct: "产品A",
    architect: "架构C",
    testOwner: "测试A",
    type: "常规",
    mine: true,
  },
  {
    id: "P674366",
    title: "【商城订单】积分溢价订单交易",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230-FYBFZ-商城平台-商城",
    domainProduct: "产品A",
    architect: "架构B",
    testOwner: "测试A",
    type: "常规",
    mine: false,
  },
  {
    id: "P674367",
    title: "【商城导购】积分溢价订单导购决策",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230-FYBFZ-商城平台-商城",
    domainProduct: "产品A",
    architect: "架构D",
    testOwner: "测试A",
    type: "常规",
    mine: false,
  },
  {
    id: "P674457",
    title: "【商城采购】口袋银行商城平台营销日期维护（每年年底一次性更新第二年）",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230-FYBFZ-商城平台-商城",
    domainProduct: "产品B",
    architect: "架构A",
    testOwner: "测试A",
    type: "常规",
    mine: false,
  },
  {
    id: "P674466",
    title: "改造银联渠道固码秒杀活动的积分定价配置逻辑",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230-FYBFZ-商城平台-商城",
    domainProduct: "产品A",
    architect: "架构E",
    testOwner: "测试A",
    type: "常规",
    mine: true,
  },
  {
    id: "P674468",
    title: "商城货架商品价格展示样式适配（CMS/移动/PP聚合页）后端",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230-FYBFZ-商城平台-商城",
    domainProduct: "产品C",
    architect: "架构E",
    testOwner: "测试A",
    type: "常规",
    mine: false,
  },
  {
    id: "P674481",
    title: "爱企查小程序安全整改后端",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230-FYBFZ-商城平台-商城",
    domainProduct: "产品D",
    architect: "架构C",
    testOwner: "测试A",
    type: "常规",
    mine: false,
  },
  {
    id: "P674491",
    title: "【爱客币】膨胀商品",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230-FYBFZ-商城平台-商城",
    domainProduct: "产品E",
    architect: "架构C",
    testOwner: "测试A",
    type: "常规",
    mine: false,
  },
  {
    id: "P674780",
    title: "【商品下架通知】膨胀标价",
    status: "已排期",
    flowProgress: "",
    versionKey: "20261230-FYBFZ-商城平台-商城",
    domainProduct: "产品A",
    architect: "架构B",
    testOwner: "测试A",
    type: "常规",
    mine: true,
    docSummary:
      "商城商品下架场景中，对膨胀标价商品生成下架通知；围绕商品下架、价格更新、渠道限制、基础商品删除、多规格 SKU 新增等事件拆分 R 任务。",
    tasks: [
      task("R744468", "商品下架通知", "研发A", "商品系统", "mallgoods-service"),
      task("R744471", "商品价格更新通知", "研发B", "商品系统", "mallgoods-service"),
      task("R744474", "商品渠道限制通知", "研发A", "商品系统", "mallgoods-service"),
      task("R744476", "基础商品删除通知", "研发A", "商品系统", "mallgoods-service", {
        processName: "需求 P674780 · 系统分析流程（测试样例）777",
      }),
      task("R744479", "多规格商品新增sku通知", "研发A", "商品系统", "mallgoods-service"),
      task("R744481", "4000010000000938接口切换", "研发B", "商城运营系统", "malladmin-http"),
      task("R744485", "4000010000000935接口切换", "研发B", "商城运营系统", "malladmin-service"),
      task("R744501", "壹佰仓 银行精选商品查询默认过滤无效商品", "研发B", "商城后台管理web系统", "mallboss-http"),
      task("R744504", "类目资质加水印QC问题修复", "研发A", "商品系统", "mallgoods-service"),
      task("R744694", "邻里积分商品增加卖点配置入口", "研发C", "商城后台管理web系统", "mallboss-http", {
        designDoc: designDocument(
          "邻里积分商品增加卖点配置入口 · 详设文档",
          "在商城后台管理 Web 端新增卖点配置入口，支持为邻里积分商品维护卖点文案并校验配置合法性。",
        ),
      }),
    ],
  },
];

const REQUIREMENTS = RAW_REQUIREMENTS.map((raw, index) => {
  const versionGroup = VERSION_GROUP_BY_KEY.get(raw.versionKey);
  if (!versionGroup) {
    throw new Error(`需求 ${raw.id} 的版本分组 ${raw.versionKey} 不存在`);
  }
  const requirement = {
    ...raw,
    version: versionGroup.version,
    versionId: versionGroup.versionId,
    releaseDate: versionGroup.releaseDate,
    tasks: raw.tasks || autoTasks(index),
    flow: REQUIREMENT_FLOW,
    mine: raw.mine === true,
  };
  requirement.requirementDoc = requirementDocument(requirement);
  return requirement;
});

function summaryOf(requirement) {
  return {
    id: requirement.id,
    title: requirement.title,
    status: requirement.status,
    flowProgress: requirement.flowProgress,
    version: requirement.version,
    versionId: requirement.versionId,
    releaseDate: requirement.releaseDate,
    domainProduct: requirement.domainProduct,
    architect: requirement.architect,
    testOwner: requirement.testOwner,
    type: requirement.type,
    mine: requirement.mine,
  };
}

function detailOf(requirement) {
  return {
    ...summaryOf(requirement),
    requirementDoc: requirement.requirementDoc,
    flow: requirement.flow,
    tasks: requirement.tasks,
  };
}

function isKnownTeam(teamId) {
  return teamId === DEMO_TEAM.id;
}

/**
 * 需求列表：按版本分组，支持我的 / 团队范围。
 * 未知团队返回 null，由调用方转成 404。
 */
export function getRequirementList({ teamId = DEMO_TEAM.id, scope = "team" } = {}) {
  if (!isKnownTeam(teamId)) return null;
  const normalizedScope = scope === "mine" ? "mine" : "team";
  const buckets = new Map(VERSION_GROUPS.map((group) => [group.key, []]));
  for (const requirement of REQUIREMENTS) {
    if (normalizedScope === "mine" && !requirement.mine) continue;
    buckets.get(requirement.versionKey).push(summaryOf(requirement));
  }
  const groups = VERSION_GROUPS.map((group) => ({
    version: group.version,
    versionId: group.versionId,
    releaseDate: group.releaseDate,
    items: buckets.get(group.key),
    total: buckets.get(group.key).length,
  })).filter((group) => group.total > 0);
  const total = groups.reduce((sum, group) => sum + group.total, 0);
  return {
    demo: true,
    team: { ...DEMO_TEAM },
    scope: normalizedScope,
    dataSource: DATA_SOURCE,
    lastSyncedAt: LAST_SYNCED_AT,
    total,
    groups,
  };
}

/** 需求详情；未知团队或需求返回 null。 */
export function getRequirementDetail({ teamId = DEMO_TEAM.id, requirementId } = {}) {
  if (!isKnownTeam(teamId)) return null;
  const requirement = REQUIREMENTS.find((item) => item.id === requirementId);
  if (!requirement) return null;
  return {
    demo: true,
    team: { ...DEMO_TEAM },
    dataSource: DATA_SOURCE,
    lastSyncedAt: LAST_SYNCED_AT,
    requirement: detailOf(requirement),
  };
}

export const REQUIREMENT_MOCK_META = Object.freeze({
  team: DEMO_TEAM,
  dataSource: DATA_SOURCE,
  lastSyncedAt: LAST_SYNCED_AT,
});
