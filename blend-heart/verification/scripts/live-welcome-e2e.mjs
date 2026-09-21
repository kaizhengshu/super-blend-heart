#!/usr/bin/env node
/**
 * 实机开题全流程（挂 OpenCode serve + 读其日志）：
 *   建会话 → 冷启动介绍（不 force question）
 *   → /bh-start-topic → 等日志 force question / asking
 *   → question.reply Pack（失败则 prompt label）
 *   → 校验第二阶段口播 / active_pack / restore intent / session.agent
 *
 *   cd blend-heart
 *   opencode serve --port 4096 --hostname 127.0.0.1 --print-logs --log-level INFO
 *   OPENCODE_SERVE_LOG=path/to/serve.txt node verification/scripts/live-welcome-e2e.mjs [baseUrl] [packId] [logPath]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildRouteQuestionSpec,
  listOpenRouteChoices,
  shortFlowName,
} from "../../.opencode/lib/bh-route-lib.js";
import {
  readActivePack,
  writeUserActivePack,
} from "../../.opencode/lib/bh-pack-mount-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASE = String(process.argv[2] || "http://127.0.0.1:4096").replace(/\/$/, "");
const WANT = String(process.argv[3] || "mattpocock").trim().toLowerCase();
const LOG =
  process.argv[4] ||
  process.env.OPENCODE_SERVE_LOG ||
  "";
const INTENT = path.join(ROOT, ".opencode/bh-agent-restore-intent.json");

const fails = [];
const oks = [];

function ok(m) {
  oks.push(m);
  console.log("  OK  ", m);
}
function fail(m) {
  fails.push(m);
  console.error("  FAIL", m);
}
function step(t) {
  console.log(`\n== ${t} ==`);
}
function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function looksLikeHtml(text) {
  const t = String(text || "").trimStart().slice(0, 32).toLowerCase();
  return t.startsWith("<!doctype") || t.startsWith("<html");
}

async function api(pathname, init = {}) {
  const r = await fetch(`${BASE}${pathname}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init.headers || {}),
    },
  });
  const text = await r.text();
  if (looksLikeHtml(text)) {
    return {
      ok: false,
      status: r.status,
      json: null,
      text,
      data: null,
      html: true,
    };
  }
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // ignore
  }
  return { ok: r.ok, status: r.status, json, text, data: json?.data ?? json };
}

function msgBlob(m) {
  if (!m || typeof m !== "object") return "";
  const chunks = [];
  if (typeof m.text === "string") chunks.push(m.text);
  for (const bag of [m.parts, m.content]) {
    if (!Array.isArray(bag)) continue;
    for (const p of bag) {
      if (p?.text) chunks.push(p.text);
      if (p?.type === "tool" || p?.name) chunks.push(JSON.stringify(p));
    }
  }
  return chunks.join("\n");
}

function resolveWantChoice(root) {
  const choices = listOpenRouteChoices(root);
  return (
    choices.find((c) => c.packId === WANT) ||
    choices.find((c) => c.id === WANT) ||
    choices.find((c) => (c.aliases || []).includes(WANT)) ||
    choices.find((c) => String(c.label).toLowerCase().includes(WANT)) ||
    choices.find((c) => c.packId === "mattpocock") ||
    choices[0]
  );
}

function readLog() {
  if (!LOG || !fs.existsSync(LOG)) return "";
  try {
    return fs.readFileSync(LOG, "utf8");
  } catch {
    return "";
  }
}

/** PowerShell 捕获 serve 日志时常在长行中间断行，会把 session id 劈开 */
function flattenLog(log) {
  return String(log || "").replace(/\r?\n/g, "");
}

/** OC 1.18：asking 中的 question 不进 REST message；用 serve 日志判定第一阶段 */
function parsePhase1FromLog(log, sid) {
  if (!log || !sid) return null;
  const flat = flattenLog(log);
  // 以本 session 的 force question 行为锚点，再向后找 asking id
  const forceRe = new RegExp(
    `force question options n=\\d+ session=${sid.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
  );
  const forceMatch = forceRe.exec(flat);
  if (!forceMatch) {
    // 尚未 force：不提前放行（避免旧 session 的 asking 污染）
    return null;
  }
  const from = forceMatch.index;
  const window = flat.slice(from, from + 12000);
  const m = window.match(/asking id=(que_[A-Za-z0-9]+)/);
  if (!m?.[1]) {
    return { ok: false, forced: true, questionId: null };
  }
  return { ok: true, questionId: m[1], forced: true };
}

async function waitFor(pred, { timeoutMs = 90000, everyMs = 1500, label = "cond" } = {}) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < timeoutMs) {
    last = await pred();
    if (last?.ok) {
      console.log("");
      return last;
    }
    process.stdout.write(`  … ${label} ${Math.round((Date.now() - t0) / 1000)}s\r`);
    await sleep(everyMs);
  }
  console.log("");
  return last || { ok: false };
}

async function main() {
  step("0. health");
  const health = await api("/global/health");
  if (!health.ok) {
    fail(`server not healthy ${BASE}`);
    process.exit(1);
  }
  ok(`server ${BASE} version=${health.data?.version || "?"}`);
  if (LOG) ok(`serve log ${LOG}`);
  else fail("no OPENCODE_SERVE_LOG / logPath — phase1 只能靠日志判定 asking");

  try {
    fs.unlinkSync(INTENT);
  } catch {
    // ignore
  }
  // 避免上一轮 active_pack 残留导致假绿
  writeUserActivePack(ROOT, "bh-dev-assist");

  const spec = buildRouteQuestionSpec(ROOT);
  ok(`registry options n=${(spec.options || []).length}`);

  const choice = resolveWantChoice(ROOT);
  const pickLabel = choice.label;
  const packId = choice.packId;
  const agent = choice.agent;
  ok(`will select packId=${packId} agent=${agent}`);

  step("1. create session");
  const created = await api("/session", { method: "POST", body: "{}" });
  const sid = created.data?.id;
  if (!sid) {
    fail(`create session failed ${created.status}`);
    process.exit(1);
  }
  ok(`session ${sid}`);

  // 显式灌「你好」，触发 chat.message → injectBoot（勿依赖 SPA 假 200）
  const boot = await api(`/api/session/${sid}/prompt`, {
    method: "POST",
    body: JSON.stringify({
      agent: "bh-welcome",
      prompt: { text: "你好" },
    }),
  });
  if (boot.ok) ok("booted via /api/session/.../prompt");
  else fail(`boot prompt failed ${boot.status}`);

  step("2. wait cold-start intro (must NOT force question yet)");
  const intro = await waitFor(
    async () => {
      const msgs = await api(`/session/${sid}/message`);
      const list = Array.isArray(msgs.data)
        ? msgs.data
        : Array.isArray(msgs.json)
          ? msgs.json
          : [];
      const blob = list.map(msgBlob).join("\n");
      const spoken =
        blob.includes("融核") ||
        blob.includes("/bh-start-topic") ||
        blob.includes("基座导引");
      const log = readLog();
      const forcedEarly = Boolean(parsePhase1FromLog(log, sid)?.forced);
      return { ok: spoken && !forcedEarly, spoken, forcedEarly };
    },
    { timeoutMs: 90000, everyMs: 1500, label: "intro" },
  );
  if (intro?.ok) ok("cold-start intro present; no early force question");
  else if (intro?.forcedEarly) {
    fail("cold-start incorrectly forced question before /bh-start-topic");
  } else {
    fail("cold-start intro not seen in session messages");
  }

  step("2b. /bh-start-topic → wait force question + asking id");
  const startTopic = await api(`/api/session/${sid}/prompt`, {
    method: "POST",
    body: JSON.stringify({
      agent: "bh-welcome",
      prompt: { text: "/bh-start-topic" },
    }),
  });
  if (startTopic.ok) ok("sent /bh-start-topic");
  else fail(`start-topic prompt failed ${startTopic.status}`);

  const phase1 = await waitFor(
    async () => {
      const log = readLog();
      const fromLog = parsePhase1FromLog(log, sid);
      if (fromLog?.ok && fromLog.questionId) return fromLog;
      return { ok: false, ...(fromLog || {}) };
    },
    { timeoutMs: 180000, everyMs: 2000, label: "start-topic-q" },
  );

  if (phase1?.ok) {
    ok(
      `start-topic: ${phase1.forced ? "force+asking" : "spoken"} q=${phase1.questionId || "-"}`,
    );
  } else {
    fail("start-topic: no force question / asking in log within timeout");
  }

  // 校验工具是否挂到 agent（权限修复后应含 bh_choose_route）
  const agents = await api("/agent");
  const list = Array.isArray(agents.data) ? agents.data : agents.data || [];
  // /agent 可能是顶层数组
  const agentList = Array.isArray(agents.json) ? agents.json : list;
  const welcome = (agentList || []).find?.(
    (a) => a.name === "bh-welcome" || a.id === "bh-welcome",
  );
  const permBlob = JSON.stringify(welcome?.permission || []);
  if (/bh_choose_route/.test(permBlob)) ok("bh-welcome permission includes bh_choose_route");
  else fail("bh-welcome permission missing bh_choose_route (model may not see tool)");

  step(`3. select ${packId} (question.reply → fallback prompt label)`);
  let selected = false;
  if (phase1?.questionId) {
    const reply = await api(`/question/${phase1.questionId}/reply`, {
      method: "POST",
      body: JSON.stringify({ answers: [[String(pickLabel)]] }),
    });
    if (reply.ok || reply.text.trim() === "true") {
      ok(`question.reply ${phase1.questionId}`);
      selected = true;
    } else {
      fail(
        `question.reply failed ${reply.status} ${String(reply.text).slice(0, 120)}`,
      );
    }
  } else {
    fail("no questionId from phase1 log — will try interrupt+prompt");
  }

  if (!selected) {
    const intr = await api(`/api/session/${sid}/interrupt`, {
      method: "POST",
      body: "{}",
    });
    if (intr.status === 204 || intr.ok) ok("session interrupted");
    else fail(`interrupt status=${intr.status}`);
    await sleep(800);

    const pr = await api(`/api/session/${sid}/prompt`, {
      method: "POST",
      body: JSON.stringify({
        agent: "bh-welcome",
        prompt: { text: pickLabel },
      }),
    });
    if (pr.ok) {
      ok(`prompted label (${pickLabel.slice(0, 28)}…)`);
      selected = true;
    } else fail(`prompt failed ${pr.status} ${pr.text.slice(0, 160)}`);
  }

  // 等插件 chat.params / route-via-message 落盘
  const routedLog = await waitFor(
    async () => {
      const log = readLog();
      const hit =
        log.includes(`route-via-message.updated pack=${packId}`) ||
        log.includes(`route-via-watcher`) ||
        log.includes(`route=${packId}`) ||
        log.includes(`question.after answer=`);
      let active = null;
      try {
        active = readActivePack(ROOT);
      } catch {
        // ignore
      }
      return { ok: hit || active === packId, hit, active };
    },
    { timeoutMs: 60000, everyMs: 1500, label: "route-apply" },
  );
  if (routedLog?.ok) ok(`route applied (log/active=${routedLog.active})`);
  else fail("plugin did not apply pack route after label prompt");

  step("4. wait phase-2 + pack commit");
  const shortName = shortFlowName(pickLabel) || packId;
  const phase2 = await waitFor(
    async () => {
      // OC 1.18：聊天消息在 /session/:id/message；/api/session/.../message 是事件流
      const msgs = await api(`/session/${sid}/message`);
      const list = Array.isArray(msgs.data)
        ? msgs.data
        : Array.isArray(msgs.json)
          ? msgs.json
          : [];
      const blob = list.map(msgBlob).join("\n");
      const entered =
        blob.includes("已按「") ||
        blob.includes("开发作业模式「") ||
        blob.includes("已决议锁定") ||
        blob.includes("已进入") ||
        blob.includes("开题选择已应用") ||
        blob.includes("路由已确认") ||
        blob.includes("已登记的业务系统") ||
        blob.includes("请陈述") ||
        blob.includes("用几句话说说") ||
        blob.includes("请用几句话说明") ||
        blob.includes("请人用几句话说明");
      const welcomeAfter =
        blob.includes("已就绪") ||
        blob.includes("环境已就绪") ||
        blob.includes("下一步怎么开口") ||
        blob.includes("你现在在这一路") ||
        blob.includes("已为您准备好") ||
        blob.includes("已为你准备好") ||
        blob.includes("ask-matt") ||
        blob.includes("using-superpowers") ||
        blob.includes("/bh-dev-assist-start-work") ||
        blob.includes("/bh-start-topic") ||
        blob.includes("Pack 补充") ||
        blob.includes("业务系统");
      const toolHit = /bh_choose_route/.test(blob);
      const routeLog = /route-via-message\.updated|route=/.test(readLog());
      let active = null;
      try {
        active = readActivePack(ROOT);
      } catch {
        // ignore
      }
      let intent = null;
      try {
        intent = JSON.parse(fs.readFileSync(INTENT, "utf8"));
      } catch {
        // ignore
      }
      const session = await api(`/session/${sid}`);
      const sessAgent =
        session.data?.agent || session.json?.agent || session.data?.data?.agent;
      // 助手侧须已口播第二阶段（含 welcome-after）；勿仅因注入用户气泡/intent 提前放行
      const assistantSpoken = list.some((m) => {
        const role = String(m?.info?.role || m?.role || "").toLowerCase();
        if (role !== "assistant") return false;
        const b = msgBlob(m);
        return (
          (b.includes("已按「") ||
            b.includes("开发作业模式「") ||
            b.includes("已决议锁定") ||
            b.includes("已进入") ||
            b.includes("你现在在这一路") ||
            b.includes("开题选择已应用")) &&
          (b.includes("已就绪") ||
            b.includes("环境已就绪") ||
            b.includes("下一步怎么开口") ||
            b.includes("已为您准备好") ||
            b.includes("已为你准备好") ||
            b.includes("ask-matt") ||
            b.includes("业务系统") ||
            b.includes("请陈述") ||
            b.includes("using-superpowers") ||
            b.includes("/bh-dev-assist-start-work"))
        );
      });
      return {
        ok:
          active === packId &&
          Boolean(intent?.agent || intent?.pack) &&
          assistantSpoken,
        entered: entered || assistantSpoken,
        welcomeAfter: welcomeAfter || assistantSpoken,
        active,
        intent,
        sessAgent,
        toolHit,
        routeLog,
        blobTail: blob.slice(-500),
      };
    },
    { timeoutMs: 180000, everyMs: 2000, label: "phase2" },
  );

  if (phase2?.entered || phase2?.toolHit) ok("phase2: route speech/tool evidence");
  else fail("phase2: missing route speech/tool evidence");

  if (phase2?.welcomeAfter) ok("phase2: welcome-after cues");
  else fail("phase2: welcome-after cues missing");

  if (phase2?.active === packId) ok(`active_pack=${packId}`);
  else fail(`active_pack want=${packId} got=${phase2?.active}`);

  if (phase2?.intent?.agent === agent || phase2?.intent?.pack === packId) {
    ok(`restore intent agent=${phase2?.intent?.agent}`);
  } else {
    fail(`restore intent missing ${JSON.stringify(phase2?.intent || null)}`);
  }

  await sleep(12000);
  const session = await api(`/session/${sid}`);
  const sessAgent =
    session.data?.agent || session.json?.agent || phase2?.sessAgent;
  if (sessAgent === agent) ok(`session.agent=${agent}`);
  else fail(`session.agent want=${agent} got=${sessAgent}`);

  step("SUMMARY");
  console.log(`  ${oks.length} OK / ${fails.length} FAIL`);
  if (fails.length) {
    for (const f of fails) console.error("  -", f);
    process.exit(1);
  }
  console.log("live welcome e2e passed");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
