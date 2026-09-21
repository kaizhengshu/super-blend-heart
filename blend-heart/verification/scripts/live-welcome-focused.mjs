#!/usr/bin/env node
/**
 * 聚焦实机：冷启动介绍 → /bh-start-topic → question → reply Pack → active_pack / intent / switch
 *   OPENCODE_SERVE_LOG=<serve-log> node verification/scripts/live-welcome-focused.mjs [baseUrl] [packId] [logPath]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listOpenRouteChoices } from "../../.opencode/lib/bh-route-lib.js";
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function readLog() {
  if (!LOG || !fs.existsSync(LOG)) return "";
  try {
    // PowerShell 捕获时会把长行中间切开（session id 可能被劈开）
    return fs.readFileSync(LOG, "utf8").replace(/\r?\n/g, "");
  } catch {
    return "";
  }
}

function resolveWant(root) {
  const choices = listOpenRouteChoices(root);
  return (
    choices.find((c) => c.packId === WANT) ||
    choices.find((c) => c.id === WANT) ||
    choices.find((c) => String(c.label).toLowerCase().includes(WANT)) ||
    choices[0]
  );
}

function readIntent() {
  try {
    return JSON.parse(fs.readFileSync(INTENT, "utf8"));
  } catch {
    return null;
  }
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
    // plain / empty
  }
  return { ok: r.ok, status: r.status, json, text, data: json?.data ?? json };
}

async function waitFor(pred, { timeoutMs = 120000, everyMs = 1500, label = "cond" } = {}) {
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

function parseQuestionId(log, sid) {
  const sidIdx = log.lastIndexOf(sid);
  if (sidIdx < 0) return null;
  const window = log.slice(Math.max(0, sidIdx - 200), sidIdx + 8000);
  const m = window.match(/asking id=(que_[A-Za-z0-9]+)/);
  return m?.[1] || null;
}

async function main() {
  writeUserActivePack(ROOT, "bh-dev-assist");
  try {
    fs.unlinkSync(INTENT);
  } catch {
    // ignore
  }

  const choice = resolveWant(ROOT);
  if (!choice) {
    console.error("no pack choice");
    process.exit(1);
  }
  console.log(`target pack=${choice.packId} agent=${choice.agent} label=${choice.label}`);
  console.log(`log=${LOG || "(none)"}`);

  const health = await api("/global/health");
  if (!health.ok) {
    console.error("server not healthy", BASE);
    process.exit(1);
  }

  const created = await api("/session", {
    method: "POST",
    body: JSON.stringify({ title: "bh-focused-block" }),
  });
  const sessionID = created.data?.id;
  if (!sessionID) {
    console.error("create session failed", created.status, created.text.slice(0, 200));
    process.exit(1);
  }
  console.log("session", sessionID);

  // OC 1.18：HTTP prompt 要 /api/session/:id/prompt + prompt.text
  const boot = await api(`/api/session/${sessionID}/prompt`, {
    method: "POST",
    body: JSON.stringify({
      agent: "bh-welcome",
      prompt: { text: "你好" },
    }),
  });
  if (!boot.ok) {
    console.error("boot prompt failed", boot.status, boot.text.slice(0, 200));
    process.exit(1);
  }
  console.log("booted");

  // 冷启动不得立刻 force question；正式开题走 /bh-start-topic
  await sleep(2500);
  {
    const log = readLog();
    const earlyForce =
      log.includes("force question options") && log.includes(sessionID);
    if (earlyForce) {
      console.error("FAIL: cold-start forced question before /bh-start-topic");
      process.exit(2);
    }
    console.log("cold-start: no early force question");
  }

  const startTopic = await api(`/api/session/${sessionID}/prompt`, {
    method: "POST",
    body: JSON.stringify({
      agent: "bh-welcome",
      prompt: { text: "/bh-start-topic" },
    }),
  });
  if (!startTopic.ok) {
    console.error("FAIL: /bh-start-topic prompt", startTopic.status);
    process.exit(2);
  }
  console.log("sent /bh-start-topic");

  const phase1 = await waitFor(
    async () => {
      const log = readLog();
      const qid = parseQuestionId(log, sessionID);
      const forced =
        log.includes("force question options") && log.includes(sessionID);
      return { ok: Boolean(qid) || forced, asking: Boolean(qid), forced, qid };
    },
    { timeoutMs: 180000, everyMs: 2000, label: "start-topic-q" },
  );
  console.log("start-topic-q", phase1);
  if (!phase1?.ok) {
    console.error("FAIL: start-topic question not reached");
    process.exit(2);
  }

  const earlyRoutes = [...readLog().matchAll(/\[bh-session-welcome\] route=([^\s]+)/g)].map(
    (m) => m[1],
  );
  // also plain log style: route=mattpocock
  const earlyPlain = [...readLog().matchAll(/message="route=([^\s]+)/g)].map((m) => m[1]);
  const blocked = (readLog().match(/block bh_choose_route/g) || []).length;
  console.log("pre-select routes", [...earlyRoutes, ...earlyPlain].slice(-8), "blocked", blocked);
  if ([...earlyRoutes, ...earlyPlain].some((r) => r === "chat" || r === choice.packId)) {
    console.error("FAIL: premature route before user pick", earlyRoutes, earlyPlain);
    process.exit(3);
  }

  const qid = phase1.qid || parseQuestionId(readLog(), sessionID);
  let selected = false;
  if (qid) {
    // 真路径：回复 question（与 Zen 弹窗同道）
    const reply = await api(`/question/${qid}/reply`, {
      method: "POST",
      body: JSON.stringify({ answers: [[String(choice.label)]] }),
    });
    console.log(
      "question.reply",
      qid,
      reply.status,
      reply.html ? "html" : String(reply.text).slice(0, 80),
    );
    selected = reply.ok || reply.text.trim() === "true" || reply.status === 200;
  }

  if (!selected) {
    // 兜底：interrupt + prompt label
    await api(`/api/session/${sessionID}/interrupt`, {
      method: "POST",
      body: "{}",
    });
    await sleep(800);
    const pr = await api(`/api/session/${sessionID}/prompt`, {
      method: "POST",
      body: JSON.stringify({
        agent: "bh-welcome",
        prompt: { text: String(choice.label) },
      }),
    });
    console.log("fallback prompt label", pr.status, pr.ok);
    selected = pr.ok;
  }
  if (!selected) {
    console.error("FAIL: could not submit pack choice");
    process.exit(4);
  }
  console.log("sent label", choice.label);

  const applied = await waitFor(
    async () => {
      const active = readActivePack(ROOT);
      const intent = readIntent();
      const log = readLog();
      const routeHits = [
        ...log.matchAll(/\[bh-session-welcome\] route=([^\s]+)/g),
        ...log.matchAll(/message="route=([^\s]+)/g),
        ...log.matchAll(/route-via-message\.updated pack=([^\s]+)/g),
      ].map((m) => m[1]);
      const switchHits = [
        ...log.matchAll(/finalize switch=([^\s]+)/g),
        ...log.matchAll(/message="finalize switch=([^\s]+)/g),
      ].map((m) => m[1]);
      const watcher = (
        log.match(/watcher apply|route-via-watcher|route-via-message/g) || []
      ).length;
      const ok =
        active === choice.packId ||
        intent?.agent === choice.agent ||
        intent?.pack === choice.packId ||
        routeHits.includes(choice.packId) ||
        switchHits.includes(choice.agent);
      return {
        ok,
        active,
        intent,
        routeHits: routeHits.slice(-6),
        switchHits,
        watcher,
        blocked: (log.match(/block bh_choose_route/g) || []).length,
      };
    },
    { timeoutMs: 120000, everyMs: 2000, label: "apply" },
  );

  console.log(JSON.stringify(applied, null, 2));
  if (!applied?.ok) {
    console.error("FAIL: pack not applied");
    process.exit(5);
  }
  if (applied.active !== choice.packId) {
    console.error(`FAIL: active_pack want=${choice.packId} got=${applied.active}`);
    process.exit(6);
  }
  if (applied.intent?.agent !== choice.agent && applied.intent?.pack !== choice.packId) {
    // intent 可能稍晚；若已 finalize switch 也算过
    if (!applied.switchHits?.includes(choice.agent)) {
      console.error(`FAIL: intent/switch missing ${JSON.stringify(applied.intent)}`);
      process.exit(7);
    }
  }
  console.log("PASS focused welcome flow");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
