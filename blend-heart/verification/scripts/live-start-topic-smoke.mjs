#!/usr/bin/env node
/**
 * 聚焦实机冒烟：/bh-start-topic 两轮向导（新开 Pack）全链路
 *   冷启动 → 第一轮 question（续跑/Pack）→ 回复 Pack label
 *   → 第二轮 question（业务系统 + 任务名）→ 回复 matrix
 *   → 建题（task-topic.md / topic-progress.md）→ active_pack 切换
 * 额外断言（稳定性/干净度）：
 *   - 全程无 `start-topic guard blocked` 红字拦截
 *   - 每轮都有 question-called（弹窗真的出来），记录桥接重试次数
 * 用法：
 *   node verification/scripts/live-start-topic-smoke.mjs [baseUrl] [serveLog] [packId]
 * 例：
 *   node verification/scripts/live-start-topic-smoke.mjs http://127.0.0.1:4199 C:\tmp\oc.err.log superpowers
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listOpenRouteChoices } from "../../.opencode/lib/bh-route-lib.js";
import {
  buildIntentQuestionSpec,
  buildSystemsQuestionSpec,
} from "../../.opencode/lib/bh-welcome-wizard-lib.js";
import { readActivePack, writeUserActivePack } from "../../.opencode/lib/bh-pack-mount-lib.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASE = String(process.argv[2] || "http://127.0.0.1:4199").replace(/\/$/, "");
const SERVE_LOG = String(process.argv[3] || "").trim();
const WANT = String(process.argv[4] || "superpowers").trim().toLowerCase();
const COLD_DEBUG = path.join(ROOT, ".opencode/bh-cold-start-debug.log");
const INTENT_FILE = path.join(ROOT, ".opencode/bh-agent-restore-intent.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function resolveWant() {
  const choices = listOpenRouteChoices(ROOT);
  return (
    choices.find((c) => c.packId === WANT) ||
    choices.find((c) => String(c.label).toLowerCase().includes(WANT)) ||
    choices[0]
  );
}

function readLog() {
  if (!SERVE_LOG || !fs.existsSync(SERVE_LOG)) return "";
  try {
    return fs.readFileSync(SERVE_LOG, "utf8");
  } catch {
    return "";
  }
}

function coldDebugTail() {
  if (!fs.existsSync(COLD_DEBUG)) return "";
  try {
    return fs.readFileSync(COLD_DEBUG, "utf8");
  } catch {
    return "";
  }
}

async function api(pathname, init = {}) {
  const r = await fetch(`${BASE}${pathname}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers || {}) },
  });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // plain
  }
  return { ok: r.ok, status: r.status, json, text, data: json?.data ?? json };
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

function findAskingId(log, afterIndex = 0) {
  const m = String(log || "").slice(afterIndex).match(/asking id=(que_[A-Za-z0-9]+)/);
  return m ? { index: afterIndex + m.index, qid: m[1] } : null;
}

async function replyQuestion(qid, answers) {
  for (const p of [`/question/${qid}/reply`, `/api/question/${qid}/reply`]) {
    const r = await api(p, { method: "POST", body: JSON.stringify({ answers }) });
    if (r.ok || r.status === 200 || String(r.text || "").trim() === "true") return r;
  }
  return { ok: false, status: 0, text: "" };
}

function topicDirFor(packId, topic) {
  const dir = path.resolve(ROOT, "..", "design-docs", packId, topic);
  const base = path.resolve(ROOT, "..", "design-docs", packId);
  if (!dir.startsWith(base + path.sep)) return null;
  return dir;
}

function countIn(tail, pattern, sessionID) {
  let n = 0;
  const re = new RegExp(pattern.replace("{sid}", sessionID), "g");
  const m = tail.match(re);
  return m ? m.length : 0;
}

async function main() {
  const choice = resolveWant();
  if (!choice) {
    console.error("no pack choice");
    process.exit(1);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const topic = `qa-smoke-${choice.packId}-${stamp.slice(-8)}`;
  console.log(`target pack=${choice.packId} topic=${topic}`);

  const prevActive = readActivePack(ROOT);
  const prevIntent = fs.existsSync(INTENT_FILE) ? fs.readFileSync(INTENT_FILE, "utf8") : null;
  const createdTopicDir = topicDirFor(choice.packId, topic);
  let sessionID = "";

  try {
    const health = await api("/global/health");
    if (!health.ok) {
      console.error("server not healthy", BASE);
      process.exit(1);
    }

    const created = await api("/session", { method: "POST", body: JSON.stringify({ title: "bh-smoke" }) });
    sessionID = created.data?.id || created.json?.id;
    if (!sessionID) {
      console.error("create session failed", created.status, created.text.slice(0, 200));
      process.exit(1);
    }
    console.log("session", sessionID);

    const boot = await api(`/api/session/${sessionID}/prompt`, {
      method: "POST",
      body: JSON.stringify({ agent: "bh-welcome", prompt: { text: "/bh-start-topic" } }),
    });
    if (!boot.ok) {
      console.error("FAIL: /bh-start-topic prompt", boot.status, boot.text.slice(0, 200));
      process.exit(2);
    }
    console.log("sent /bh-start-topic");

    // —— 第一轮 question ——
    const q1 = await waitFor(
      async () => {
        const hit = findAskingId(readLog());
        return { ok: Boolean(hit?.qid), qid: hit?.qid || null, index: hit?.index || 0 };
      },
      { timeoutMs: 90000, everyMs: 2000, label: "round-1 question" },
    );
    if (!q1.qid) {
      console.error("FAIL: round-1 question never appeared");
      process.exit(3);
    }
    console.log("round-1 question", q1.qid);

    const r1 = await replyQuestion(q1.qid, [[choice.label]]);
    console.log("reply round-1", r1.status, r1.ok ? "ok" : String(r1.text).slice(0, 120));
    if (!r1.ok && r1.status !== 200 && String(r1.text).trim() !== "true") {
      console.error("FAIL: round-1 reply rejected");
      process.exit(4);
    }
    const tReply1 = Date.now();

    // —— 第二轮 question（业务系统 + 任务名）——
    const q2 = await waitFor(
      async () => {
        const log = readLog();
        const hit = findAskingId(log, q1.index + 20);
        return { ok: Boolean(hit?.qid), qid: hit?.qid || null, index: hit?.index || 0 };
      },
      { timeoutMs: 120000, everyMs: 2000, label: "round-2 question" },
    );
    const round2Ms = Date.now() - tReply1;
    if (!q2.qid) {
      console.error(`FAIL: round-2 question never appeared (${round2Ms}ms after reply1)`);
      process.exit(5);
    }
    console.log(`round-2 question ${q2.qid} after ${round2Ms}ms`);

    const sys = buildSystemsQuestionSpec(ROOT);
    const sysOption = (sys.spec?.options || []).find((o) => o.description !== "_none_");
    const systemRow = sys.skip || !sysOption ? [] : [sysOption.label];
    const matrix = sys.skip ? [[topic]] : [systemRow, [topic]];
    const r2 = await replyQuestion(q2.qid, matrix);
    console.log("reply round-2", r2.status, r2.ok ? "ok" : String(r2.text).slice(0, 120));
    if (!r2.ok && r2.status !== 200 && String(r2.text).trim() !== "true") {
      console.error("FAIL: round-2 reply rejected");
      process.exit(6);
    }

    // —— 建题 + active_pack ——
    const done = await waitFor(
      async () => {
        const contract = createdTopicDir
          ? path.join(createdTopicDir, "task-topic.md")
          : "";
        const hit = Boolean(createdTopicDir && fs.existsSync(contract));
        const active = readActivePack(ROOT);
        return { ok: hit && active === choice.packId, hit, active, contract };
      },
      { timeoutMs: 180000, everyMs: 2000, label: "topic created" },
    );
    if (!done.ok) {
      console.error("FAIL: topic not created / pack not applied", JSON.stringify(done));
      process.exit(7);
    }
    console.log("topic created", done.contract);

    // —— 稳定性/干净度断言 ——
    await sleep(1500);
    const tail = coldDebugTail();
    const blocked = countIn(tail, `start-topic guard blocked tool=[^ ]+ session=${sessionID}`, sessionID);
    const questionCalled = countIn(tail, `bridge question-called session=${sessionID}`, sessionID);
    const retries = countIn(tail, `bridge retry .*session=${sessionID}`, sessionID);
    console.log(`diagnostics blocked=${blocked} question-called=${questionCalled} retries=${retries}`);

    let fail = false;
    if (blocked > 0) {
      console.error(`FAIL: ${blocked} red guard blocks during wizard`);
      fail = true;
    }
    if (questionCalled < 2) {
      console.error(`FAIL: expected >=2 question-called, got ${questionCalled}`);
      fail = true;
    }
    if (retries > 2) {
      console.error(`FAIL: bridge retried too many times (${retries})`);
      fail = true;
    }
    if (fail) process.exit(8);
    console.log(`PASS smoke: pack=${choice.packId} round2=${round2Ms}ms blocked=${blocked} retries=${retries}`);
  } finally {
    // 清理：删除本次冒烟创建的题目录（仅限设计产物目录），还原 active_pack 与 restore-intent
    if (createdTopicDir && fs.existsSync(createdTopicDir)) {
      const base = path.resolve(ROOT, "..", "design-docs", choice.packId);
      if (createdTopicDir.startsWith(base + path.sep)) {
        fs.rmSync(createdTopicDir, { recursive: true, force: true });
        console.log("cleaned topic dir", createdTopicDir);
      }
    }
    try {
      writeUserActivePack(ROOT, prevActive);
    } catch {
      // ignore
    }
    if (prevIntent) {
      try {
        fs.writeFileSync(INTENT_FILE, prevIntent, "utf8");
      } catch {
        // ignore
      }
    } else if (fs.existsSync(INTENT_FILE)) {
      try {
        fs.rmSync(INTENT_FILE, { force: true });
      } catch {
        // ignore
      }
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
