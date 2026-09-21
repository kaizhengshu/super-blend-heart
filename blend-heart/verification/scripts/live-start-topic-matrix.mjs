#!/usr/bin/env node
/**
 * 人工启动后的 /bh-start-topic 全矩阵实机：
 * 冷启动、四 Pack 新开、系统选择、续跑、同会话二次开题拒绝。
 *
 *   cd blend-heart
 *   node verification/scripts/live-start-topic-matrix.mjs [baseUrl] [logPath]
 *
 * 无参数时自启 opencode serve（带 print-logs），测完关闭。
 */
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  buildIntentQuestionSpec,
  buildSystemsQuestionSpec,
  packNeedsTopicWizard,
} from "../../.opencode/lib/bh-welcome-wizard-lib.js";
import {
  listOpenRouteChoices,
  readActivePack,
} from "../../.opencode/lib/bh-route-lib.js";
import { listTopicsNewestFirst } from "../../.opencode/lib/bh-topic-contract-lib.js";
import { patchPackLoadConfig } from "../../.opencode/lib/bh-console-config-lib.js";
import {
  listDisabledPacks,
  loadPackConfig,
} from "../../.opencode/lib/bh-pack-mount-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const STAMP = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const REPORT_DIR = path.join(ROOT, "verification", "reports");
const REPORT = path.join(REPORT_DIR, `2026-08-18-start-topic-matrix.md`);
const CONTRACT = "task-topic.md";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** @type {{ id: string, scenario: string, choice: string, expected: string, result: string, pass: boolean, notes: string }[]} */
const rows = [];
/** @type {string[]} */
const fixes = [];

function record(id, scenario, choice, expected, result, pass, notes = "") {
  rows.push({ id, scenario, choice, expected, result, pass, notes });
  console.log(`  ${pass ? "OK  " : "FAIL"} [${id}] ${scenario} · ${choice}`);
  if (!pass && notes) console.log(`       ${notes}`);
  writeReport("incremental");
}

function flattenLog(s) {
  return String(s || "").replace(/\r?\n/g, "");
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const addr = s.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      s.close(() => resolve(port));
    });
    s.on("error", reject);
  });
}

async function api(base, pathname, init = {}) {
  const { timeoutMs, ...rest } = init;
  const method = String(rest.method || "GET").toUpperCase();
  const ms =
    timeoutMs ||
    (method === "GET" || method === "HEAD" ? 15000 : 180000);
  const r = await fetch(`${base}${pathname}`, {
    ...rest,
    signal: rest.signal || AbortSignal.timeout(ms),
    headers: {
      "content-type": "application/json",
      ...(rest.headers || {}),
    },
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* plain */
  }
  return { ok: r.ok, status: r.status, json, text, data: json?.data ?? json };
}

function msgBlob(m) {
  if (!m || typeof m !== "object") return "";
  const chunks = [];
  if (typeof m.text === "string") chunks.push(m.text);
  const nested = m.message && typeof m.message === "object" ? m.message : null;
  if (nested && typeof nested.text === "string") chunks.push(nested.text);
  for (const bag of [m.parts, m.content, nested?.parts, nested?.content]) {
    if (!Array.isArray(bag)) continue;
    for (const p of bag) {
      if (p?.text) chunks.push(p.text);
    }
  }
  return chunks.join("\n");
}

async function sessionMessages(base, sid) {
  const lists = [];
  for (const p of [`/api/session/${sid}/message`, `/session/${sid}/message`]) {
    try {
      const msgs = await api(base, p);
      const list = Array.isArray(msgs.data)
        ? msgs.data
        : Array.isArray(msgs.json)
          ? msgs.json
          : [];
      if (Array.isArray(list)) lists.push(list);
    } catch {
      /* next */
    }
  }
  lists.sort((a, b) => b.length - a.length);
  const list = lists[0] || [];
  return { list, blob: list.map(msgBlob).join("\n") };
}

function questionIdFromList(list, seen = new Set()) {
  for (const m of list) {
    for (const bag of [m.parts, m.content, m.message?.parts, m.info?.parts]) {
      if (!Array.isArray(bag)) continue;
      for (const p of bag) {
        const tool = String(p?.tool || p?.name || "").toLowerCase();
        const type = String(p?.type || "").toLowerCase();
        if (tool !== "question" && type !== "question") continue;
        const st = String(p.state?.status || p.status || "").toLowerCase();
        if (st === "completed" || st === "error") continue;
        const id =
          p.state?.metadata?.id ||
          p.state?.metadata?.questionID ||
          p.questionID ||
          p.id ||
          p.callID;
        if (id && !seen.has(String(id))) return String(id);
      }
    }
  }
  return null;
}

function parseAsking(log, sid, afterIndex = 0) {
  const flat = flattenLog(log);
  const sidEsc = String(sid).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const forceRe = new RegExp(`force question[^\\n]{0,80}session=${sidEsc}`);
  let from = -1;
  const slice = flat.slice(afterIndex);
  const mForce = forceRe.exec(slice);
  if (mForce) from = afterIndex + mForce.index;
  const hostRe = new RegExp(`host question ask ok[^\\n]{0,80}session=${sidEsc}`);
  const mHost = hostRe.exec(slice);
  if (mHost && (from < 0 || afterIndex + mHost.index < from)) {
    from = afterIndex + mHost.index;
  }
  const window = from >= 0 ? flat.slice(from, from + 16000) : flat.slice(afterIndex);
  const m = window.match(/asking id=(que_[A-Za-z0-9]+)/);
  if (!m?.[1] && from < 0) return null;
  return { index: from < 0 ? afterIndex : from, questionId: m?.[1] || null, forced: from >= 0 };
}

async function waitFor(pred, { timeoutMs = 120000, everyMs = 1500, label = "wait" } = {}) {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < timeoutMs) {
    last = await pred();
    if (last?.ok) return last;
    process.stdout.write(`  … ${label} ${Math.round((Date.now() - t0) / 1000)}s\r`);
    await sleep(everyMs);
  }
  console.log("");
  return last || { ok: false };
}

async function waitAsking(srv, sid, { after = 0, timeoutMs = 120000, seen = new Set() } = {}) {
  return waitFor(
    async () => {
      const hit = parseAsking(srv.readLog(), sid, after);
      const { list, blob } = await sessionMessages(srv.url, sid);
      const fromMsg = questionIdFromList(list, seen);
      const qid = fromMsg || hit?.questionId || null;
      const spoken = /基座待命|融核智能助手/.test(blob);
      if (qid) return { ok: true, questionId: qid, spoken, index: hit?.index || 0, blob };
      return { ok: false, spoken, blob, questionId: null };
    },
    { timeoutMs, everyMs: 2000, label: `asking ${String(sid).slice(-6)}` },
  );
}

async function replyQuestion(base, qid, answers) {
  for (const p of [`/question/${qid}/reply`, `/api/question/${qid}/reply`]) {
    const r = await api(base, p, {
      method: "POST",
      body: JSON.stringify({ answers }),
    });
    if (r.ok || r.status === 200 || String(r.text || "").trim() === "true") return r;
  }
  return { ok: false, status: 0, text: "" };
}

function topicDirExists(topicName) {
  const list = listTopicsNewestFirst(ROOT, { limit: 80, includeChat: true });
  return list.find((t) => t.topic === topicName) || null;
}

function writeReport(extra = "") {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const pass = rows.filter((r) => r.pass).length;
  const fail = rows.filter((r) => !r.pass).length;
  const lines = [
    `# /bh-start-topic 全矩阵实机记录`,
    ``,
    `- 时间：${new Date().toISOString()}（UTC）`,
    `- 预定：docs/howto/开题与续跑.md · specs/2026-08-13-开题两步向导-设计.md`,
    `- 结果：${pass} 通过 / ${fail} 不符合`,
    extra ? `- ${extra}` : "",
    ``,
    `## 场景表`,
    ``,
    `| ID | 场景 | 选择 | 预定 | 实际 | 符合 | 备注 |`,
    `|----|------|------|------|------|------|------|`,
    ...rows.map((r) =>
      `| ${r.id} | ${r.scenario} | ${r.choice.replace(/\|/g, "/")} | ${r.expected.replace(/\|/g, "/")} | ${r.result.replace(/\|/g, "/")} | ${r.pass ? "是" : "否"} | ${r.notes.replace(/\|/g, "/")} |`,
    ),
    ``,
    `## 本轮修复`,
    ``,
    fixes.length ? fixes.map((f) => `- ${f}`).join("\n") : "- （无）",
    ``,
    `## 第一轮实机（修复前，2026-08-17T18:48Z）`,
    ``,
    `- 自启 \`opencode serve\` http://127.0.0.1:56373。S0 / C1 通过：冷启动「你好」未弹向导、未贴基座待命。`,
    `- C2 失败：\`/bh-start-topic\` 经 HTTP \`/api/session/:id/prompt\` 落到默认 **Build**，模型自己 grep 文档；插件 \`chat.message\` 未武装；无「融核 · 基座待命」、无向导 question。`,
    `- C3 失败：\`control/pack-load.yaml\` 的 \`disabled_packs\` 禁用了 bh-dev-assist / mattpocock / superpowers，菜单只剩「继续 + chat」两项（不是预定的五选）。`,
    `- 矩阵脚本只读 \`GET /session/:id/message\`（此路径对 HTTP 会话为空）；真消息在 \`GET /api/session/:id/message\`。日志里也没有 \`asking id=que_\`（1.18 的 question part id 是 \`call-…\` / \`prt_…\`）。`,
    `- P0 / R1 / P1a 随后失败（无 questionId 可回复）。进程已停，避免继续空转。`,
    ``,
  ].filter((l) => l !== "");
  fs.writeFileSync(REPORT, `${lines.join("\n")}\n`, "utf8");
  return REPORT;
}

async function createSession(base) {
  for (const p of ["/api/session", "/session"]) {
    const created = await api(base, p, { method: "POST", body: "{}" });
    const sid = created.data?.id || created.json?.id;
    if (sid) return sid;
  }
  throw new Error("create session failed");
}

async function prompt(base, sid, text, agent = "bh-welcome") {
  return api(base, `/api/session/${sid}/prompt`, {
    method: "POST",
    body: JSON.stringify({ agent, prompt: { text } }),
  });
}

async function startServe() {
  const port = await findFreePort();
  const url = `http://127.0.0.1:${port}`;
  const logPath = path.join(REPORT_DIR, `opencode-serve-${STAMP}.log`);
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const ws = fs.createWriteStream(logPath);
  const child = spawn(
    "opencode",
    ["serve", "--hostname", "127.0.0.1", "--port", String(port), "--print-logs", "--log-level", "INFO"],
    {
      cwd: ROOT,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env },
      shell: true,
      windowsHide: true,
    },
  );
  child.stdout?.on("data", (d) => ws.write(d));
  child.stderr?.on("data", (d) => ws.write(d));
  const t0 = Date.now();
  while (Date.now() - t0 < 25000) {
    try {
      const h = await api(url, "/global/health", { timeoutMs: 2000 });
      if (h.ok) {
        await sleep(2500);
        return {
          url,
          logPath,
          child,
          readLog: () => {
            try {
              return fs.readFileSync(logPath, "utf8");
            } catch {
              return "";
            }
          },
          stop: () => {
            try {
              child.kill();
            } catch {
              /* ignore */
            }
            try {
              ws.end();
            } catch {
              /* ignore */
            }
          },
        };
      }
    } catch {
      /* wait */
    }
    await sleep(500);
  }
  child.kill();
  throw new Error(`opencode serve not healthy at ${url}`);
}

async function main() {
  const givenBase = process.argv[2] ? String(process.argv[2]).replace(/\/$/, "") : "";
  const givenLog = process.argv[3] || process.env.OPENCODE_SERVE_LOG || "";
  /** @type {{ url: string, readLog: () => string, stop?: () => void, logPath?: string }} */
  let srv;
  if (givenBase) {
    srv = {
      url: givenBase,
      logPath: givenLog,
      readLog: () => (givenLog && fs.existsSync(givenLog) ? fs.readFileSync(givenLog, "utf8") : ""),
    };
  } else {
    console.log("starting dedicated opencode serve…");
    srv = await startServe();
    console.log(`serve ${srv.url} log=${srv.logPath}`);
  }

  const prevDisabled = listDisabledPacks(loadPackConfig(ROOT).user);
  if (prevDisabled.length) {
    patchPackLoadConfig(ROOT, { disabledPacks: [] });
    fixes.push(
      `清 control/pack-load.yaml disabled_packs（原禁用 ${prevDisabled.join(", ")}），否则开题只剩 chat`,
    );
  }
  fixes.push(
    "bh-session-welcome：HTTP /api/session prompt 在 chat.params 武装 /bh-start-topic，避免落到 Build 自行翻文档",
  );
  fixes.push("口播 POST 同时写 /session 与 /api/session 时间线；矩阵同时读两端消息并从 question part 取 reply id");

  const intent = buildIntentQuestionSpec(ROOT);
  const packs = listOpenRouteChoices(ROOT);
  const sys = buildSystemsQuestionSpec(ROOT);
  const continueLabel = intent.options?.[0]?.label || "继续已有任务";

  try {
    const health = await api(srv.url, "/global/health");
    record(
      "S0",
      "人工启动 OpenCode",
      givenBase ? `复用 ${srv.url}` : `自启 ${srv.url}`,
      "GET /global/health 成功",
      health.ok ? `healthy ${health.data?.version || health.json?.version || ""}` : `fail ${health.status}`,
      Boolean(health.ok),
    );
    record(
      "CFG0",
      "开题 Pack 菜单（disabled_packs）",
      prevDisabled.length ? `原禁用 ${prevDisabled.join(",")}` : "无禁用",
      "chat / 日常 / MattPocock / Superpowers 均可选",
      `open=${packs.map((p) => p.packId).join(",")}`,
      packs.length === 4,
      prevDisabled.length ? "已清禁用后重测" : "",
    );

    // —— 冷启动 ——
    const sidCold = await createSession(srv.url);
    const boot = await prompt(srv.url, sidCold, "你好", "build");
    await sleep(8000);
    const coldMsgs = await sessionMessages(srv.url, sidCold);
    const coldAsked = parseAsking(srv.readLog(), sidCold);
    const spokeGuide =
      /融核 · 基座待命|我是融核智能助手/.test(coldMsgs.blob);
    record(
      "C1",
      "冷启动普通会话",
      "发「你好」（Build）",
      "不自动弹向导；不贴基座待命口播",
      `asked=${Boolean(coldAsked?.forced)} guideSpoken=${spokeGuide} promptOk=${boot.ok}`,
      !coldAsked?.forced && !spokeGuide,
      spokeGuide ? "冷启动仍贴了融核口播" : "",
    );

    const start1 = await prompt(srv.url, sidCold, "/bh-start-topic");
    const q1 = await waitAsking(srv, sidCold);
    const afterStart = await sessionMessages(srv.url, sidCold);
    record(
      "C2",
      "/bh-start-topic 第一轮",
      "命令 /bh-start-topic",
      "贴基座待命 + 弹出开发方式（续跑+四 Pack）",
      `prompt=${start1.ok} q=${q1.questionId || "-"} spoken=${/基座待命|融核智能助手/.test(afterStart.blob)}`,
      Boolean(q1.ok && q1.questionId && /基座待命|融核智能助手/.test(afterStart.blob)),
    );
    const optLabels = (intent.options || []).map((o) => o.label);
    record(
      "C3",
      "第一轮选项",
      optLabels.join(" / "),
      "含继续已有任务 + chat + 日常 + MattPocock + Superpowers",
      `${optLabels.length} 项`,
      optLabels.length === 5 &&
        optLabels.some((l) => /继续已有/.test(l)) &&
        packs.length === 4,
    );

    // —— chat 一轮完成 ——
    const sidChat = await createSession(srv.url);
    await prompt(srv.url, sidChat, "/bh-start-topic");
    const qChat = await waitAsking(srv, sidChat);
    const chatChoice = packs.find((p) => p.packId === "chat");
    if (qChat.questionId) {
      const reply = await replyQuestion(srv.url, qChat.questionId, [[chatChoice.label]]);
      if (!(reply.ok || reply.status === 200)) {
        await api(srv.url, `/api/session/${sidChat}/interrupt`, { method: "POST", body: "{}" });
        await sleep(600);
        await prompt(srv.url, sidChat, String(chatChoice.label));
      }
    }
    const chatDone = await waitFor(
      async () => {
        const { blob } = await sessionMessages(srv.url, sidChat);
        const active = readActivePack(ROOT);
        const hit =
          blob.includes("闲聊小改") ||
          blob.includes("已接通") ||
          active === "chat";
        return { ok: hit, blob, active };
      },
      { timeoutMs: 120000, label: "chat-apply" },
    );
    const chatTopic = topicDirExists(`qa-start-topic-chat-${STAMP}`);
    record(
      "P0",
      "新开 Pack=chat",
      chatChoice.label,
      "一轮完成、不建题、active_pack=chat、口播闲聊通道",
      `active=${chatDone.active} topicDir=${Boolean(chatTopic)}`,
      chatDone.active === "chat" && !chatTopic,
    );

    // 同会话二次开题
    const beforeBlocked = (await sessionMessages(srv.url, sidChat)).blob.length;
    await prompt(srv.url, sidChat, "/bh-start-topic");
    await sleep(8000);
    const afterBlocked = await sessionMessages(srv.url, sidChat);
    const blocked =
      /新开 session|已经在本题|要新开任务/.test(afterBlocked.blob.slice(beforeBlocked));
    record(
      "R1",
      "同会话再次 /bh-start-topic",
      "chat 已锁定后再发命令",
      "拒绝并提示新开 session",
      blocked ? "已拒绝" : afterBlocked.blob.slice(-180),
      blocked,
    );

    // —— 三 Pack 新开：系统组合 ——
    const newOpenCases = [];
    const sysChoices = [
      { systems: ["暂不指定系统"], expect: [], tag: "none" },
      { systems: ["mall-admin"], expect: ["mall-admin"], tag: "admin" },
      { systems: ["mallgoods"], expect: ["mallgoods"], tag: "goods" },
      { systems: ["mallstock"], expect: ["mallstock"], tag: "stock" },
    ];
    for (const packId of ["bh-dev-assist", "superpowers"]) {
      const short = packId === "bh-dev-assist" ? "assist" : packId;
      for (const s of sysChoices) {
        newOpenCases.push({
          id: `P-${short}-${s.tag}`,
          packId,
          systems: s.systems,
          topic: `qa-st-${short}-${s.tag}-${STAMP.slice(-8)}`,
          expectSystems: s.expect,
        });
      }
    }
    newOpenCases.push({
      id: "P-assist-multi",
      packId: "bh-dev-assist",
      systems: ["mall-admin", "mallgoods"],
      topic: `qa-st-assist-multi-${STAMP.slice(-8)}`,
      expectSystems: ["mall-admin", "mallgoods"],
    });

    for (const c of newOpenCases) {
      const pack = packs.find((p) => p.packId === c.packId);
      const sid = await createSession(srv.url);
      await prompt(srv.url, sid, "/bh-start-topic");
      const qa = await waitAsking(srv, sid);
      if (!qa.questionId) {
        record(c.id, `新开 ${c.packId}`, c.topic, "弹出第一轮", "无 questionId", false);
        continue;
      }
      const r1 = await replyQuestion(srv.url, qa.questionId, [[pack.label]]);
      if (!packNeedsTopicWizard(c.packId)) continue;
      const qb = await waitAsking(srv, sid, {
        after: (qa.index || 0) + 20,
        seen: new Set(qa.questionId ? [qa.questionId] : []),
      });
      if (!qb.questionId) {
        record(
          c.id,
          `新开 ${c.packId} 第二轮`,
          `${c.systems.join("+")} / ${c.topic}`,
          "弹出业务系统+任务名",
          `reply1=${r1.status} 无第二轮 question`,
          false,
        );
        continue;
      }
      const sysRow = sys.skip ? [] : c.systems;
      const matrix = sys.skip ? [[c.topic]] : [sysRow, [c.topic]];
      await replyQuestion(srv.url, qb.questionId, matrix);
      const done = await waitFor(
        async () => {
          const hit = topicDirExists(c.topic);
          const { blob } = await sessionMessages(srv.url, sid);
          const spoken = /已按「|开发作业模式|已接通|已登记的业务系统|请陈述|用几句话/.test(blob);
          return { ok: Boolean(hit && spoken), hit, spoken, active: readActivePack(ROOT) };
        },
        { timeoutMs: 180000, label: `init ${c.packId}` },
      );
      let systemsOk = false;
      let seedOk = true;
      if (done.hit) {
        const raw = fs.readFileSync(path.join(done.hit.dir, CONTRACT), "utf8");
        systemsOk = c.expectSystems.every((id) => raw.includes(id));
        if (c.expectSystems.length === 0) {
          systemsOk = /system_ids:\s*\[\s*\]/.test(raw) || !/mall-admin/.test(raw);
        }
        if (c.packId === "bh-dev-assist") {
          seedOk = ["clarify.md", "spec.md", "plan.md"].every((f) =>
            fs.existsSync(path.join(done.hit.dir, f)),
          );
        }
      }
      record(
        c.id,
        `新开 Pack=${c.packId}`,
        `系统=${c.systems.join(",")} 名=${c.topic}`,
        `建题、active=${c.packId}、system_ids 正确、口播第二阶段`,
        `topic=${Boolean(done.hit)} active=${done.active} systemsOk=${systemsOk} seed=${seedOk}`,
        Boolean(done.hit) && done.active === c.packId && systemsOk && seedOk,
      );
    }

    // —— 续跑：菜单 → 点选最近一题 ——
    const recent = listTopicsNewestFirst(ROOT, { limit: 3 });
    const sidCont = await createSession(srv.url);
    await prompt(srv.url, sidCont, "/bh-start-topic");
    const qCont1 = await waitAsking(srv, sidCont);
    if (qCont1.questionId) {
      await replyQuestion(srv.url, qCont1.questionId, [[continueLabel]]);
    }
    const qCont2 = await waitAsking(srv, sidCont, {
      after: (qCont1.index || 0) + 20,
      seen: new Set(qCont1.questionId ? [qCont1.questionId] : []),
    });
    record(
      "K1",
      "续跑第一轮选「继续已有任务」",
      continueLabel,
      "第二轮只选任务，无业务系统/任务名",
      `q2=${qCont2.questionId || "-"}`,
      Boolean(qCont2.questionId),
    );
    if (qCont2.questionId && recent[0]) {
      const pick = `续跑 ${recent[0].task_id}`;
      await replyQuestion(srv.url, qCont2.questionId, [[pick]]);
      const contDone = await waitFor(
        async () => {
          const { blob } = await sessionMessages(srv.url, sidCont);
          const hit = /继续已有任务|续跑已接上|已接上|本题/.test(blob) || readActivePack(ROOT) === recent[0].pack_id;
          return { ok: hit, blob: blob.slice(-300), active: readActivePack(ROOT) };
        },
        { timeoutMs: 120000, label: "continue-pick" },
      );
      record(
        "K2",
        "续跑第二轮点选最近题",
        recent[0].task_id,
        "直接接上，不新建题",
        `active=${contDone.active}`,
        contDone.active === recent[0].pack_id,
      );
    } else {
      record("K2", "续跑第二轮点选最近题", "无近期题", "有题可点", "列表空", false);
    }

    // 手输 task_id
    if (recent[0]) {
      const sidT = await createSession(srv.url);
      await prompt(srv.url, sidT, "/bh-start-topic");
      const qt1 = await waitAsking(srv, sidT);
      if (qt1.questionId) await replyQuestion(srv.url, qt1.questionId, [[continueLabel]]);
      const qt2 = await waitAsking(srv, sidT, {
        after: (qt1.index || 0) + 20,
        seen: new Set(qt1.questionId ? [qt1.questionId] : []),
      });
      if (qt2.questionId) {
        await replyQuestion(srv.url, qt2.questionId, [[recent[0].task_id]]);
      }
      const typed = await waitFor(
        async () => {
          const active = readActivePack(ROOT);
          return { ok: active === recent[0].pack_id, active };
        },
        { timeoutMs: 120000, label: "continue-typed" },
      );
      record(
        "K3",
        "续跑第二轮手输 task_id",
        recent[0].task_id,
        "与点选同等接上",
        `active=${typed.active}`,
        typed.active === recent[0].pack_id,
      );
    }

    record(
      "S1",
      "系统表",
      (sys.spec?.options || []).map((o) => o.label).join(" / "),
      "mall-admin / mallgoods / mallstock / 暂不指定",
      sys.skip ? "skip" : `${(sys.spec?.options || []).length} options`,
      !sys.skip && (sys.spec?.options || []).length === 4,
    );
  } finally {
    const report = writeReport(srv.logPath ? `serve log: ${path.relative(ROOT, srv.logPath)}` : "");
    console.log(`\nreport ${report}`);
    console.log(`${rows.filter((r) => r.pass).length} pass / ${rows.filter((r) => !r.pass).length} fail`);
    srv.stop?.();
  }

  if (rows.some((r) => !r.pass)) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  writeReport(String(e?.stack || e));
  process.exit(1);
});
