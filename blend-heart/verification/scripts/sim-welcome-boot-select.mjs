#!/usr/bin/env node
/**
 * 模拟开题全流程（不启 OpenCode 宿主）：
 *   1 冷启动默认 Agent
 *   2 冷启动介绍 + /bh-start-topic 后的 question 选项
 *   3 禁止「按历史 newest session」误切 Pack Agent
 *   4 人选各 Pack → 路由 / 入口 Agent / 第二阶段口播 / welcome-after / reload intent
 *
 *   cd blend-heart && node verification/scripts/sim-welcome-boot-select.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  applyPackRoute,
  buildRouteAppliedMessage,
  buildRouteQuestionSpec,
  buildPhase1BootPayload,
  buildSpokenBootInstruction,
  HOST_PLUGINS,
  listOpenRouteChoices,
  loadPackWelcomeAfter,
  parseRouteChoice,
  readActivePack,
  shortFlowName,
  switchPrimaryAgent,
} from "../../.opencode/lib/bh-route-lib.js";
import { isContinueMenuChoice } from "../../.opencode/lib/bh-topic-contract-lib.js";
import { loadPackConfig } from "../../.opencode/lib/bh-pack-mount-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const INTENT = path.join(ROOT, ".opencode/bh-agent-restore-intent.json");
const SESSION_STATE = path.join(ROOT, ".opencode/bh-welcome-session.json");

/** @type {string[]} */
const fails = [];
/** @type {string[]} */
const oks = [];
/** @type {string[]} */
const log = [];

function ok(m) {
  oks.push(m);
  console.log("  OK  ", m);
}
function fail(m) {
  fails.push(m);
  console.error("  FAIL", m);
}
function step(title) {
  console.log(`\n== ${title} ==`);
  log.push(title);
}

function readJson(p, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return fallback;
  }
}

function writeIntent(sessionID, agent, pack) {
  fs.mkdirSync(path.dirname(INTENT), { recursive: true });
  fs.writeFileSync(
    INTENT,
    `${JSON.stringify({ sessionID, agent, pack, at: new Date().toISOString() }, null, 2)}\n`,
    "utf8",
  );
}

function clearIntent() {
  try {
    fs.unlinkSync(INTENT);
  } catch {
    // ignore
  }
}

function readIntentFresh() {
  const j = readJson(INTENT);
  if (!j?.sessionID || !j?.agent) return null;
  const at = Date.parse(j.at || "");
  if (Number.isFinite(at) && Date.now() - at > 3 * 60 * 1000) return null;
  return j;
}

/** 模拟插件冷启动决策：有历史 routed 但无 reload intent → 不得切 Pack Agent */
function coldStartShouldSwitchPackAgent(historySessions, currentSessionID) {
  const intent = readIntentFresh();
  if (intent && intent.sessionID === currentSessionID) {
    return { switch: true, agent: intent.agent, reason: "reload-intent" };
  }
  const hist = historySessions?.[currentSessionID];
  if (hist?.agent && hist.agent !== "build") {
    // 冷启动即使有历史 Pack 会话也不切；保持普通 Build
    return { switch: false, agent: "build", reason: "cold-start-ignore-history" };
  }
  return { switch: false, agent: "build", reason: "fresh" };
}

async function main() {
  const prevPack = readActivePack(ROOT);
  clearIntent();

  try {
    // -------------------------------------------------------------------------
    step("1. 冷启动配置（设计入口）");
    const oc = readJson(path.join(ROOT, ".opencode/opencode.json"), {});
    if (oc.default_agent === "build") ok("opencode.json default_agent=build");
    else fail(`default_agent=${oc.default_agent}`);

    const plugins = Array.isArray(oc.plugin) ? oc.plugin.map(String) : [];
    if (JSON.stringify(plugins) === JSON.stringify([...HOST_PLUGINS])) {
      ok("plugin[] = pack-skills → session-welcome → dev-runtime");
    } else fail(`plugin 顺序不符: ${JSON.stringify(plugins)}`);

    // -------------------------------------------------------------------------
    step("2. 口播在 /bh-start-topic 后贴出");
    const phase1 = buildPhase1BootPayload(ROOT);
    const boot = buildSpokenBootInstruction(ROOT);
    const q = buildRouteQuestionSpec(ROOT);

    if (
      (phase1.spokenExact.includes("——融核") ||
        phase1.spokenExact.includes("基座待命")) &&
      (phase1.spokenExact.includes("续跑") ||
        phase1.spokenExact.includes("开发方式"))
    ) {
      ok("介绍含融核开场 + 向导引导");
    } else fail("介绍缺口播或向导引导");

    if (
      boot === phase1.userPrompt &&
      !boot.includes("<!-- BH_OPTIONS -->") &&
      boot.trim() !== "你好"
    ) {
      ok("boot 来自宿主 phase-1 组装且非假发你好");
    } else fail("boot 未正确组装");

    if (
      boot.includes("禁止复述") &&
      !boot.includes("立刻调用一次 question") &&
      !boot.includes("只调工具")
    ) {
      ok("冷启动勿复述、不强制 question");
    } else fail("冷启动仍强制 question 或未禁复述");

    if (
      boot.includes("基座导引") ||
      boot.includes("/bh-start-topic") ||
      boot.includes("低延迟") ||
      boot.includes("禁止长思考")
    ) {
      ok("第一阶段导引约束");
    } else fail("第一阶段约束缺失");

    const choices = listOpenRouteChoices(ROOT);
    const expectN = 1 + choices.length;
    if (q.options?.length === expectN) {
      ok(`question 选项数=${q.options.length}（继续+${choices.length} Pack）`);
    } else fail(`question 选项不符: ${q.options?.length} 期望 ${expectN}`);

    const cont = q.options[0];
    if (
      isContinueMenuChoice(cont.label) ||
      cont.description === "c" ||
      String(cont.label).startsWith("继续")
    ) {
      ok(`继续选项 label=${String(cont.label).slice(0, 24)}…`);
    } else fail(`继续选项异常: ${JSON.stringify(cont)}`);

    const packLabels = new Set(choices.map((r) => r.label));
    let humanLabels = 0;
    for (const o of q.options.slice(1)) {
      if (packLabels.has(o.label)) humanLabels++;
      // UI 不展示代号：description 留空，解析靠 label
      if (String(o.description || "").trim()) {
        fail(`Pack 选项 description 应为空，实际=${o.description} label=${o.label}`);
      }
    }
    if (humanLabels === choices.length) ok(`Pack 选项全部用人话 label（${humanLabels}）`);
    else fail(`人话 label 仅 ${humanLabels}/${choices.length}`);

    console.log("  · 选项预览:");
    for (const o of q.options) {
      console.log(`      ${o.label}`);
    }

    // -------------------------------------------------------------------------
    step("3. 冷启动不得按历史会话乱切 Agent");
    const fakeHistory = {
      ses_old_assist: { agent: "bh-dev-assist", pack: "bh-dev-assist" },
      ses_old_mattpocock: { agent: "bh-mattpocock", pack: "mattpocock" },
      ses_old_sp: { agent: "bh-superpowers", pack: "superpowers" },
    };
    // 模拟：OpenCode 打开时 newest=历史 superpowers 会话，且无 intent
    const d1 = coldStartShouldSwitchPackAgent(fakeHistory, "ses_old_sp");
    if (!d1.switch && d1.agent === "build") {
      ok(`历史 ses_old_sp → 仍保持 build（${d1.reason}）`);
    } else fail(`历史会话误切: ${JSON.stringify(d1)}`);

    // 模拟：刚选 Pack 后的 reload intent
    writeIntent("ses_new", "bh-superpowers", "superpowers");
    const d2 = coldStartShouldSwitchPackAgent(fakeHistory, "ses_new");
    if (d2.switch && d2.agent === "bh-superpowers") {
      ok(`reload intent 命中 ses_new → 恢复 bh-superpowers`);
    } else fail(`reload intent 未生效: ${JSON.stringify(d2)}`);

    // intent 会话不匹配 → 不切
    const d3 = coldStartShouldSwitchPackAgent(fakeHistory, "ses_other");
    if (!d3.switch) ok("intent 会话不匹配 → 不切 Pack Agent");
    else fail(`intent 误匹配: ${JSON.stringify(d3)}`);
    clearIntent();

    // allowCycle=false：开题切 welcome 不会走 cycle（无 client 时仅缺 client，steps 应体现）
    const sw = await switchPrimaryAgent(
      { /* 无 tui */ },
      "bh-welcome",
      { sessionID: "ses_sim", allowCycle: false, blendHeartRoot: ROOT },
    );
    if ((sw.steps || []).some((s) => String(s).includes("allowCycle=false"))) {
      ok("switchPrimaryAgent(allowCycle=false) 跳过 Tab/Ctrl+. 循环");
    } else {
      // 无 baseUrl 时可能先失败在 missing paths；仍检查未出现 cycle
      const joined = (sw.steps || []).join("|");
      if (!joined.includes("agent.cycle") && !joined.includes("fallback cycle")) {
        ok("allowCycle=false 路径未触发 cycle（无 set-agent base）");
      } else fail(`allowCycle=false 仍 cycle: ${joined}`);
    }

    // -------------------------------------------------------------------------
    step("4. 人选 Pack 全流程（四 Pack + 解析 label）");
    const { packs } = loadPackConfig(ROOT);
    const packIds = Object.keys(packs || {}).sort();
    if (packIds.length < 4) fail(`登记 Pack 过少: ${packIds.join(",")}`);

    for (const packId of packIds) {
      const def = packs[packId];
      const label = String(def.label || packId);
      const routeId = String(def.route_id ?? "");
      const expectAgent = String(def.agent || "").trim();

      // 4a 用弹窗提交值（人话 label）解析
      const byLabel = parseRouteChoice(label, ROOT);
      if (byLabel?.packId === packId) ok(`[${packId}] parse(label) → pack`);
      else fail(`[${packId}] parse(label) 失败: ${label}`);

      // 4b 用数字也能解析
      const byNum = parseRouteChoice(routeId, ROOT);
      if (byNum?.packId === packId) ok(`[${packId}] parse(${routeId}) → pack`);
      else fail(`[${packId}] parse(route_id=${routeId}) 失败`);

      // 4c 应用路由
      const routed = applyPackRoute(ROOT, packId);
      if (routed.active_pack === packId && routed.agent === expectAgent) {
        ok(`[${packId}] route → agent=${routed.agent}`);
      } else {
        fail(
          `[${packId}] route 不符 active=${routed.active_pack} agent=${routed.agent} expect=${expectAgent}`,
        );
      }

      // 4d 第二阶段口播
      const msg = buildRouteAppliedMessage(
        { ...routed, label },
        ROOT,
      );
      const short = shortFlowName(label);
      if (
        msg.includes(`开发作业模式「${short}」已决议锁定`) ||
        msg.includes(`开发作业模式「${short}」已锁定`) ||
        msg.includes("开发作业模式「") ||
        msg.includes(`作业模式「${short}」已锁定`) ||
        msg.includes("已锁定") ||
        msg.includes(`好，已按「${short}」开场`) ||
        msg.includes("已按「")
      ) {
        ok(`[${packId}] 第二阶段含模式锁定口播`);
      } else fail(`[${packId}] 第二阶段缺短名口播`);

      if (
        msg.includes("请陈述") ||
        msg.includes("用几句话说说") ||
        msg.includes("当前序列生效") ||
        msg.includes("你现在在这一路") ||
        msg.includes("业务系统")
      ) {
        ok(`[${packId}] 第二阶段含系统表/收需求`);
      } else fail(`[${packId}] 第二阶段缺收需求`);

      // 第一阶段不应出现在选后文（选后才有系统表是对的）
      if (
        !msg.includes("请先选择本次要用的开发流程") &&
        !msg.includes("先选一种开发方式就行") &&
        !msg.includes("选完我会告诉你下一步怎么开口")
      ) {
        ok(`[${packId}] 选后不再重复第一阶段选流程句`);
      } else fail(`[${packId}] 选后仍含第一阶段选流程`);

      const after = loadPackWelcomeAfter(ROOT, packId, { label, short });
      if (after && msg.includes("Pack 补充") && msg.includes(after.slice(0, 12))) {
        ok(`[${packId}] welcome-after 已拼入（${after.length} 字）`);
      } else if (!after) {
        fail(`[${packId}] 缺少 welcome-after.md`);
      } else {
        fail(`[${packId}] welcome-after 未进入选后口播`);
      }

      // 工具侧提示入口 Agent
      if (msg.includes(expectAgent) || msg.includes("bh_switch_agent")) {
        ok(`[${packId}] 工具侧提及入口 Agent / 切换`);
      } else fail(`[${packId}] 工具侧缺 Agent 提示`);

      // 4e 模拟 commit 写 restore intent（reload 后用）
      const ses = `ses_sim_${packId}`;
      writeIntent(ses, routed.agent, packId);
      const intent = readIntentFresh();
      if (
        intent?.sessionID === ses &&
        intent?.agent === expectAgent &&
        intent?.pack === packId
      ) {
        ok(`[${packId}] reload intent 已写入`);
      } else fail(`[${packId}] reload intent 异常 ${JSON.stringify(intent)}`);

      // 命中恢复
      const d = coldStartShouldSwitchPackAgent({}, ses);
      if (d.switch && d.agent === expectAgent) ok(`[${packId}] reload 后应恢复 ${expectAgent}`);
      else fail(`[${packId}] reload 恢复失败 ${JSON.stringify(d)}`);
      clearIntent();
    }

    // -------------------------------------------------------------------------
    step("4+. 设计链路串联（新会话视角）");
    console.log(`
  期望时序:
    冷启动 / 新会话
      → default_agent=build（普通 OpenCode，不贴口播）
      → 直接聊天走 Build；开题请 /bh-start-topic
      → /bh-start-topic → 贴基座待命 → INTENT 弹窗 → 人选 Pack / 续跑
      → active_pack + 切入口 Agent + 建题确认
      → reload intent 仅服务本次 reload，冷启动不读历史 session 乱切
`);
    ok("串联说明已打印（人工对照）");

    // 现存历史 session 文件提示（不改盘）
    const st = readJson(SESSION_STATE, { sessions: {} });
    const nHist = Object.keys(st.sessions || {}).length;
    console.log(`  · 盘上历史 routed 会话数=${nHist}（冷启动应忽略其 Agent，除非 reload intent）`);
  } finally {
    // 恢复测前 active_pack，避免污染本机
    try {
      if (prevPack) applyPackRoute(ROOT, prevPack);
    } catch {
      // ignore
    }
    clearIntent();
  }

  console.log(`\n==== SUMMARY ${oks.length} OK / ${fails.length} FAIL ====`);
  if (fails.length) {
    console.error("失败项:");
    for (const f of fails) console.error(" -", f);
    process.exit(1);
  }
  console.log("全流程逻辑模拟通过。");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
