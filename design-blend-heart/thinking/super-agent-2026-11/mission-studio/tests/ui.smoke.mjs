import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");
const jsdomPkg = process.env.JSDOM_PKG || "";
if (!jsdomPkg) {
  console.error("set JSDOM_PKG to the temp dir containing node_modules/jsdom");
  process.exit(2);
}
const require = createRequire(path.join(jsdomPkg, "package.json"));
const { JSDOM, VirtualConsole } = require("jsdom");

const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const engine = fs.readFileSync(path.join(root, "engine.js"), "utf8");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");

const vc = new VirtualConsole();
vc.on("jsdomError", (e) => console.error("JSDOM:", e.message));

const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ""), {
  url: "http://localhost/mission-studio/index.html",
  runScripts: "outside-only",
  pretendToBeVisual: true,
  virtualConsole: vc,
});
const { window } = dom;
window.eval(engine);
window.eval(app);
window.document.dispatchEvent(new window.Event("DOMContentLoaded"));

const $ = (s) => window.document.querySelector(s);
const $$ = (s) => [...window.document.querySelectorAll(s)];
let failed = 0;
const assert = (cond, msg) => {
  if (!cond) {
    failed++;
    console.error("  FAIL " + msg);
  } else {
    console.log("  ok  " + msg);
  }
};
const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));

const MS = window.__MS__;
const clickNode = (id) => {
  const el = $$(".node").find((x) => x.dataset.id === id);
  if (el) click(el);
  return el;
};
const runUntil = (pred, max, step) => {
  for (let i = 0; i < max; i++) {
    MS.api.tick(step || 300);
    if (pred()) return true;
  }
  return false;
};

console.log("ui smoke");

assert(window.document.body.classList.contains("simple"), "默认简洁模式");
click($("#btnDetail"));
assert(!window.document.body.classList.contains("simple"), "切换详细模式");
assert($("#btnDetail").textContent.includes("简洁"), "详细模式按钮显示简洁");
click($("#btnDetail"));
assert(window.document.body.classList.contains("simple"), "切回简洁模式");

MS.api.load("migration");
assert($$(".node").length === 12, "迁移场景渲染 12 个节点（实际 " + $$(".node").length + "）");
assert($$("#simpleTasks .st-row").length === 12, "简洁模式任务清单 12 项");
click($('[data-left="pack"]'));
assert(!$("#packPane").classList.contains("hidden"), "切换到 Pack 面板");
assert($$("#packList .pack").length === 7, "Pack 面板 7 个可拖项");
assert($("#packList .pack").draggable === true, "Pack 卡片可拖拽");
click($('[data-left="task"]'));
const beforeZoom = $("#zoomLabel").textContent;
click($("#zoomIn"));
assert($("#zoomLabel").textContent !== beforeZoom, "缩放控件生效");
assert($$("#packList .pack").length === 7, "Pack 目录 7 项");
assert($("#mTitle").textContent.includes("支付网关"), "Mission 标题渲染");
assert($$("#validation .err").length === 0, "DAG 校验无错误");
assert($("#mProg").textContent === "0%", "初始进度 0%");

// 覆盖矩阵
click($('[data-tab="coverage"]'));
assert($$("#tab-coverage .cov-row").length === window.BHEngine.BH_CASES.length, "覆盖矩阵渲染全部用例");
assert($$("#tab-coverage .cov-row.bad").length === 0, "覆盖矩阵无失败用例");
assert($("#tab-coverage").textContent.includes("全部通过"), "覆盖矩阵显示全部通过");
click($('[data-tab="inspect"]'));

// 选中节点 -> 详情
clickNode("test");
assert($("#fTitle") && $("#fTitle").value.includes("联调"), "点击节点打开详情并带出标题");

// 添加节点 / 删除
click($('[data-add="task"]'));
assert($$(".node").length === 13, "添加节点后 13 个");
const added = $$(".node").find((el) => el.classList.contains("sel"));
assert(!!added, "新节点自动选中");
click($("#nodeDel"));
assert($$(".node").length === 12, "删除节点后回到 12 个");

// 闸门：跑到 Attention
MS.api.load("migration");
$("#autoApprove").checked = false;
MS.api.reset();
const gotAttention = runUntil(() => MS.mission.attentions.length > 0, 200, 300);
assert(gotAttention, "跑到闸门并产生 Attention");
assert(MS.mission.status === "waiting_human", "Mission 状态为 waiting_human");
assert($$(".node.awaiting").length === 1, "画布上有 1 个待审批节点");
assert(!!$("#attnOk"), "详情里出现通过/驳回按钮");
const gateId = MS.mission.attentions[0].nodeId;
assert(MS.mission.state[gateId].status === "awaiting", "闸门节点处于 awaiting");
console.log("      attention:", MS.mission.attentions[0].question);

// 通过 -> 解锁下游
click($("#attnOk"));
assert(MS.mission.state[gateId].status === "done", "点击通过后闸门完成");
assert(MS.mission.attentions.length === 0, "Attention 已清空");
if (MS.running) click($("#btnRun"));

// 自动通过跑完整场景
$("#autoApprove").checked = true;
MS.api.reset();
const done = runUntil(() => MS.mission.status === "succeeded", 600, 500);
assert(done, "自动通过模式下 Mission 跑完");
assert(MS.mission.progress() === 1, "进度 100%");
assert(MS.mission.reports.length >= 13, "报告数 >= 节点数（" + MS.mission.reports.length + "）");
assert(MS.mission.tokens > 0, "累计 token > 0（" + Math.round(MS.mission.tokens) + "k）");
assert(MS.mission.events.some((e) => e.type === "failed"), "演示里包含一次失败");
assert(MS.mission.events.some((e) => e.type === "retry"), "演示里包含一次重试");
assert($("#mStatus").textContent.includes("完成"), "头部状态显示完成");

// 卡壳场景：停下来，出现处理选项，强制完成后跑通
MS.api.load("stuck");
$("#autoApprove").checked = false;
MS.api.reset();
const stuck = runUntil(() => MS.mission.attentions.some((a) => a.kind === "stuck"), 300, 300);
assert(stuck, "卡壳场景产生 stuck attention");
assert($$(".node.stuck").length === 1, "画布上有 1 个卡住节点");
assert($("#buddy").dataset.mood === "worried", "融融切换为担心表情");
assert(!!$("#attnOk"), "出现卡壳处理按钮");
const stuckNode = MS.mission.attentions.find((a) => a.kind === "stuck").nodeId;
MS.mission.resolveStuck(stuckNode, "强制完成");
const stuckDone = runUntil(() => MS.mission.status === "succeeded", 600, 400);
assert(stuckDone, "强制完成后跑通");
assert(MS.mission.reports.some((r) => r.forced), "留下强制完成报告");

// 融融接管：计划时间线 + 混合任务 + 审批
MS.api.load("mission");
$("#autoApprove").checked = false;
MS.api.reset();
assert($$(".node").length === 5, "融融场景 5 个任务");
assert($$("#planline .pl-slot").length === 4, "计划时间线 4 个时间点");
assert($$("#planline .p-chip").length === 5, "时间线覆盖 5 个任务");
assert($("#planline").textContent.includes("值守中"), "计划线显示值守中");
assert($("#tab-inspect").textContent.includes("只记录"), "Mission 概览展示单跑策略");
assert($("#tab-inspect").textContent.includes("为什么需要这一层"), "Mission 概览展示适用边界");
assert($("#tab-inspect").textContent.includes("异常策略"), "Mission 概览展示异常策略");
const implEl = clickNode("m-impl");
assert(!!implEl, "选中实现节点");
assert($("#tab-inspect").textContent.includes("BH 兼容"), "节点详情展示 BH 兼容");
assert(!!$('#tab-inspect a[href*="/batch/jobs/"]'), "节点可直接跳 BH 任务");
const kinds = new Set(MS.plan.nodes.map((n) => n.kind));
assert(kinds.has("workflow") && kinds.has("prompt") && kinds.has("script"), "混合 Pack / 提示词 / 脚本");
const started = runUntil(() => MS.mission.state["m-research"].status === "running" && MS.mission.state["m-script"].status === "running", 40, 100);
assert(started, "1 点并行启动调研与脚本");
assert(MS.mission.contextRecord("m-research").parent === "mission:mission", "每个节点有父上下文记录");
assert(MS.mission.contextRecord().nodes["m-research"].state === "running", "根记录聚合子状态");
assert(MS.mission.state["m-design"].status === "scheduled", "设计未到 2 点不启动");
const designAttention = runUntil(() => MS.mission.attentions.some((a) => a.kind === "approval"), 200, 100);
assert(designAttention, "设计完成停下来等验收");
assert(MS.mission.status === "waiting_human", "审批时 Mission 等人");
const approvalNode = MS.mission.attentions.find((a) => a.kind === "approval").nodeId;
MS.mission.approve(approvalNode, "通过", "演示");
const implStarted = runUntil(() => MS.mission.state["m-impl"].status === "running" || MS.mission.state["m-impl"].status === "awaiting", 200, 100);
assert(implStarted, "验收通过后 3 点开工实现");

// 团队模板：匹配 + 一键应用
click($("#btnTemplates"));
assert(!$("#tplModal").classList.contains("hidden"), "打开模板弹窗");
assert($$("#tplList .tpl-card").length === 4, "模板列表 4 个");
$("#tplReq").value = "支付网关 v3 迁移，要求灰度";
click($("#tplMatch"));
assert($("#tplList").textContent.includes("版本迁移"), "需求匹配到迁移模板");
click($("#tplList .tpl-card .apply"));
assert(!!$("#tplConfirm"), "先进入预览");
assert(!MS.plan.template, "预览阶段不改计划");
assert($("#tplList").textContent.includes("确认应用"), "预览显示确认按钮");
click($("#tplConfirm"));
assert($("#tplModal").classList.contains("hidden"), "确认后关闭弹窗");
assert(MS.plan.template && MS.plan.template.id === "mission", "计划带模板来源");
assert(MS.plan.goal.includes("支付网关 v3"), "需求写入 Mission 目标");

// 拖 Pack 到画布创建任务
MS.api.load("mission");
click($('[data-left="pack"]'));
const packCard = $("#packList .pack");
const dt = {
  data: {},
  effectAllowed: "",
  dropEffect: "copy",
  setData(k, v) { this.data[k] = v; },
  getData(k) { return this.data[k] || ""; },
};
const dragEv = new window.Event("dragstart", { bubbles: true });
Object.defineProperty(dragEv, "dataTransfer", { value: dt });
packCard.dispatchEvent(dragEv);
const dropEv = new window.Event("drop", { bubbles: true, cancelable: true });
Object.defineProperty(dropEv, "dataTransfer", { value: dt });
dropEv.clientX = 800;
dropEv.clientY = 500;
$("#canvasWrap").dispatchEvent(dropEv);
assert(MS.plan.nodes.length === 6, "拖 Pack 后新增节点");
assert(MS.plan.nodes[MS.plan.nodes.length - 1].pack === "superpowers", "新节点继承 Pack");
click($("#nodeDel"));
assert(MS.plan.nodes.length === 5, "删除拖入节点");

// 撤销 / 重做
click($('[data-left="pack"]'));
click($("#packList .pack .pack-add"));
assert(MS.plan.nodes.length === 6, "Pack + 添加节点");
click($("#btnUndo"));
assert(MS.plan.nodes.length === 5, "撤销添加");
click($("#btnRedo"));
assert(MS.plan.nodes.length === 6, "重做添加");
click($("#btnUndo"));

// 多选 + 批量面板
const n1 = $$(".node").find((el) => el.dataset.id === "m-research");
const n2 = $$(".node").find((el) => el.dataset.id === "m-script");
click(n1);
n2.dispatchEvent(new window.MouseEvent("click", { bubbles: true, ctrlKey: true }));
assert($$(".node.sel").length === 2, "Ctrl 点击多选 2 个节点");
assert($("#tab-inspect").textContent.includes("已选 2 个节点"), "多选面板显示");
click($("#multiClear"));

// 右键菜单复制
const ctxNode = $$(".node").find((el) => el.dataset.id === "m-impl");
ctxNode.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, clientX: 600, clientY: 400 }));
assert(!$("#ctxMenu").classList.contains("hidden"), "右键菜单打开");
click($('#ctxMenu [data-act="duplicate"]'));
assert(MS.plan.nodes.length === 6, "复制节点");
click($("#btnUndo"));
assert(MS.plan.nodes.length === 5, "撤销复制");

// 缩略图
assert($$("#miniSvg rect").length >= 6, "缩略图渲染节点与视口");

// 另外两个场景
for (const key of ["whitepaper", "incident"]) {
  MS.api.load(key);
  $("#autoApprove").checked = true;
  MS.api.reset();
  const ok = runUntil(() => MS.mission.status === "succeeded", 600, 500);
  assert(ok, key + " 场景跑通（" + MS.mission.status + "）");
}

console.log(failed ? "\n" + failed + " failed" : "\nall ui checks passed");
process.exitCode = failed ? 1 : 0;
window.close();
