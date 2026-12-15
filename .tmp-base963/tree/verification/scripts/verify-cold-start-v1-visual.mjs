#!/usr/bin/env node
/**
 * 视觉验收：V1 legacy 贴口播后，Zen Web DOM 是否可见「融核智能助手」。
 *
 *   node verification/scripts/verify-cold-start-v1-visual.mjs [baseUrl]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPhase1BootPayload } from "../../.opencode/lib/bh-route-lib.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const base = String(process.argv[2] || process.env.OPENCODE_SERVER_URL || "http://localhost:4096")
  .replace(/\/$/, "");
const outDir = path.join(root, ".opencode", "live-cold-start");

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function json(url, init) {
  const res = await fetch(url, init);
  const raw = await res.text();
  let data = null;
  try {
    data = JSON.parse(raw);
  } catch {
    /* */
  }
  return { ok: res.ok, status: res.status, raw, data, html: raw.trimStart().startsWith("<") };
}

async function createSession() {
  const r = await json(`${base}/api/session`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: "{}",
  });
  return r.data?.data?.id || r.data?.id || null;
}

async function postV1Spoken(sid, text) {
  const r = await json(`${base}/session/${sid}/message`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      agent: "bh-welcome",
      noReply: true,
      parts: [{ type: "text", text }],
    }),
  });
  return r.ok && !r.html;
}

async function v1HasSpoken(sid) {
  const r = await json(`${base}/session/${sid}/message`);
  if (!r.ok || r.html) return false;
  const list = r.data?.data || r.data || [];
  const blob = JSON.stringify(list);
  return (
    blob.includes("融核智能助手") &&
    blob.includes("/bh-start-topic") &&
    (blob.includes("基座待命") || blob.includes("怎么开始"))
  );
}

async function selectSession(sid) {
  await json(`${base}/tui/select-session`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ sessionID: sid }),
  });
}

async function screenshot(sid) {
  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    console.log("FAIL playwright not installed — npm i -D playwright");
    return { ok: false, reason: "no-playwright" };
  }
  fs.mkdirSync(outDir, { recursive: true });
  const chromePath = [
    process.env.CHROME_PATH,
    process.env.LOCALAPPDATA + "\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    process.env.LOCALAPPDATA + "\\Microsoft\\Edge\\Application\\msedge.exe",
  ].find((p) => p && fs.existsSync(p));
  const browser = await chromium.launch({
    headless: true,
    ...(chromePath ? { executablePath: chromePath } : { channel: "chrome" }),
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await sleep(1500);
    for (const u of [
      `${base}/session/${sid}`,
      `${base}/`,
    ]) {
      try {
        await page.goto(u, { waitUntil: "domcontentloaded", timeout: 10000 });
        await sleep(2000);
      } catch {
        /* */
      }
    }
    const body = await page.innerText("body").catch(() => "");
    const shot = path.join(outDir, `v1-visual-${Date.now()}.png`);
    await page.screenshot({ path: shot, fullPage: true });
    fs.writeFileSync(path.join(outDir, "last-body.txt"), body.slice(0, 12000), "utf8");
    const visible =
      (body.includes("你好，我是融核智能助手") || body.includes("融核智能助手")) &&
      body.includes("/bh-start-topic") &&
      (body.includes("基座待命") || body.includes("怎么开始"));
    console.log("SHOT", shot);
    console.log("VISIBLE", visible, "bodyLen", body.length);
    return { ok: visible, shot, body };
  } finally {
    await browser.close();
  }
}

async function main() {
  console.log("base=", base);
  const { spokenExact } = buildPhase1BootPayload(root);
  if (!spokenExact.includes("融核智能助手")) {
    console.error("FAIL spokenExact parse");
    process.exit(2);
  }
  const health = await json(`${base}/api/session`);
  if (!health.ok) {
    console.error("FAIL server down");
    process.exit(2);
  }
  const sid = await createSession();
  console.log("session", sid);
  if (!sid) process.exit(2);
  await selectSession(sid);
  const posted = await postV1Spoken(sid, spokenExact);
  console.log("v1Post", posted);
  await sleep(500);
  const apiOk = await v1HasSpoken(sid);
  console.log("v1Api", apiOk);
  const ui = await screenshot(sid);
  fs.writeFileSync(
    path.join(outDir, "v1-visual-report.json"),
    `${JSON.stringify({ base, sid, posted, apiOk, uiOk: ui.ok, shot: ui.shot, at: new Date().toISOString() }, null, 2)}\n`,
  );
  if (!apiOk || !ui.ok) {
    console.error("RESULT FAIL apiOk=", apiOk, "uiOk=", ui.ok);
    process.exit(3);
  }
  console.log("RESULT PASS");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
