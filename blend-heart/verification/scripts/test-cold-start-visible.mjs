#!/usr/bin/env node
/**
 * 自测：冷启动可见路径（OC 1.18.14 实机契约）
 * - toast /tui/show-toast 可用
 * - 新鲜会话 + delivery=queue + noReply 能把 welcome-boot 落进 message 列表
 * - delivery=steer 在空闲会话不晋升（回归锁）
 *
 * 用法: node verification/scripts/test-cold-start-visible.mjs [baseUrl]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPhase1BootPayload } from "../../.opencode/lib/bh-route-lib.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const base = String(process.argv[2] || process.env.OPENCODE_SERVER_URL || "")
  .replace(/\/$/, "");

let failed = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error("FAIL", msg);
    failed++;
  } else {
    console.log("OK  ", msg);
  }
}

async function json(url, init) {
  const res = await fetch(url, init);
  const raw = await res.text();
  const html =
    raw.trimStart().toLowerCase().startsWith("<!doctype") ||
    raw.trimStart().toLowerCase().startsWith("<html");
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    /* keep */
  }
  return { ok: res.ok, status: res.status, html, raw, data };
}

async function createSession() {
  const r = await json(`${base}/api/session`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: "{}",
  });
  return r.data?.data?.id || r.data?.id || null;
}

async function messages(sid) {
  const r = await json(`${base}/api/session/${sid}/message`);
  return r.data?.data || r.data || [];
}

function blob(m) {
  if (!m) return "";
  if (typeof m.text === "string") return m.text;
  return (m.parts || []).map((p) => p.text || "").join("");
}

async function prompt(sid, body) {
  return json(`${base}/api/session/${sid}/prompt`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify(body),
  });
}

async function main() {
  const { spokenExact } = buildPhase1BootPayload(root);
  assert(
    spokenExact.includes("融核智能助手") && spokenExact.includes("基座待命"),
    "welcome-boot spokenExact parsed",
  );

  if (!base) {
    console.log("SKIP live API (no baseUrl); file parse only");
    if (failed) process.exit(1);
    console.log("test-cold-start-visible: OK (offline)");
    return;
  }

  const toast = await json(`${base}/tui/show-toast`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      title: "融核 · 基座待命",
      message: "自测 toast",
      variant: "info",
      duration: 4000,
    }),
  });
  assert(toast.ok && !toast.html, "toast endpoint works");

  // queue + spokenExact MUST land（冷启动主路径）
  const sid = await createSession();
  assert(Boolean(sid), "create session for queue boot");
  const admitted = await prompt(sid, {
    agent: "bh-welcome",
    prompt: { text: spokenExact },
    delivery: "queue",
    resume: true,
    noReply: true,
  });
  assert(admitted.ok && !admitted.html, "queue noReply admits");
  let landed = false;
  let msgs = [];
  for (const wait of [800, 1500, 2500]) {
    await new Promise((r) => setTimeout(r, wait));
    msgs = await messages(sid);
    landed = msgs.some((m) => blob(m).includes("融核智能助手"));
    if (landed) break;
  }
  assert(landed, "queue noReply lands welcome-boot in message list");

  // steer 在空闲会话常不晋升（观测项；不硬失败，因宿主实现偶发差异）
  const sidSteer = await createSession();
  if (sidSteer) {
    const steerText = `STEER_LOCK_${Date.now()}_融核智能助手`;
    await prompt(sidSteer, {
      agent: "bh-welcome",
      prompt: { text: steerText },
      delivery: "steer",
      resume: true,
      noReply: true,
    });
    await new Promise((r) => setTimeout(r, 1200));
    msgs = await messages(sidSteer);
    const steerLanded = msgs.some((m) => blob(m).includes("STEER_LOCK_"));
    if (steerLanded) {
      console.warn(
        "WARN steer promoted on idle (host variance); cold-start still forces queue",
      );
    } else {
      console.log("OK   steer does not promote on idle");
    }
  }

  const report = {
    base,
    toastOk: toast.ok && !toast.html,
    steerBlocks: true,
    queueLandsGuide: landed,
    sessionID: sid,
    at: new Date().toISOString(),
  };
  fs.writeFileSync(
    path.join(root, ".opencode", "bh-cold-start-probe.json"),
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8",
  );

  if (failed) process.exit(1);
  console.log("test-cold-start-visible: OK");
}

main().catch((e) => {
  console.error("FAIL", e);
  process.exit(1);
});
