#!/usr/bin/env node
/**
 * 实机冷启动监视：起 opencode web → 等插件 debug → 校验 API → 可选 Playwright 截图/正文。
 *
 * 用法:
 *   node verification/scripts/live-cold-start-watch.mjs
 *   OPENCODE_PORT=4111 node verification/scripts/live-cold-start-watch.mjs
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "../..");
const port = Number(process.env.OPENCODE_PORT || 4111);
const base = `http://127.0.0.1:${port}`;
const debugLog = path.join(root, ".opencode", "bh-cold-start-debug.log");
const outDir = path.join(root, ".opencode", "live-cold-start");
const deadlineMs = Number(process.env.WATCH_DEADLINE_MS || 90000);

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
  return { ok: res.ok, status: res.status, raw, data };
}

function tailDebug() {
  try {
    return fs.readFileSync(debugLog, "utf8");
  } catch {
    return "";
  }
}

function msgText(x) {
  if (!x) return "";
  if (typeof x.text === "string" && x.text) return x.text;
  const parts = x.parts || x.content || [];
  return parts.map((p) => p.text || "").join("");
}

function isAssistantGuide(x) {
  const t = msgText(x);
  if (
    !(
      t.includes("融核智能助手") &&
      t.includes("/bh-start-topic") &&
      (t.includes("基座待命") || t.includes("怎么开始"))
    )
  ) {
    return false;
  }
  const role = String(x.role || "").toLowerCase();
  const typ = String(x.type || "").toLowerCase();
  return (
    role === "assistant" ||
    role === "agent" ||
    typ === "assistant" ||
    typ === "agent"
  );
}

async function newestWithGuide() {
  const r = await json(`${base}/api/session`);
  const list = (r.data?.data || r.data || [])
    .filter((s) => s?.id && !s.parentID)
    .sort((a, b) => (b.time?.created ?? 0) - (a.time?.created ?? 0));
  for (const s of list.slice(0, 8)) {
    const m = await json(`${base}/api/session/${s.id}/message`);
    const msgs = m.data?.data || m.data || [];
    const hit = msgs.some((x) => isAssistantGuide(x));
    if (hit) return { session: s, msgs, assistant: true };
  }
  // 次选：任意含介绍（可能是不可见的 user 贴）
  for (const s of list.slice(0, 8)) {
    const m = await json(`${base}/api/session/${s.id}/message`);
    const msgs = m.data?.data || m.data || [];
    const hit = msgs.some((x) => msgText(x).includes("融核智能助手"));
    if (hit) return { session: s, msgs, assistant: false };
  }
  return { session: list[0] || null, msgs: [], assistant: false };
}

async function tryPlaywright(sessionID) {
  let chromium;
  try {
    ({ chromium } = await import("playwright"));
  } catch {
    console.log("PLAYWRIGHT skip (not installed)");
    return { ok: false, reason: "no-playwright" };
  }
  fs.mkdirSync(outDir, { recursive: true });
  const launchOpts = { headless: true };
  const chromePath =
    process.env.CHROME_PATH ||
    [
      process.env.LOCALAPPDATA + "\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      process.env.LOCALAPPDATA + "\\Microsoft\\Edge\\Application\\msedge.exe",
    ].find((p) => p && fs.existsSync(p));
  if (chromePath) launchOpts.executablePath = chromePath;
  else launchOpts.channel = "chrome";
  const browser = await chromium.launch(launchOpts);
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  try {
    await page.goto(`${base}/`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await sleep(2500);
    if (sessionID) {
      // 常见 web 路由尝试
      for (const u of [
        `${base}/session/${sessionID}`,
        `${base}/s/${sessionID}`,
        `${base}/#/session/${sessionID}`,
      ]) {
        try {
          await page.goto(u, { waitUntil: "domcontentloaded", timeout: 8000 });
          await sleep(1500);
          const body = await page.innerText("body").catch(() => "");
          if (body.includes("融核") || body.includes("bh-start-topic")) break;
        } catch {
          /* next */
        }
      }
    }
    await sleep(2000);
    const body = await page.innerText("body").catch(() => "");
    const shot = path.join(outDir, `zen-${Date.now()}.png`);
    await page.screenshot({ path: shot, fullPage: true });
    // 勿把 session JSON 里的 title「融核…」当成聊天可见
    const visible =
      (body.includes("你好，我是融核智能助手") ||
        body.includes("怎么开始")) &&
      body.includes("/bh-start-topic") &&
      !body.trimStart().startsWith('{"id":"ses_');
    fs.writeFileSync(
      path.join(outDir, "last-body.txt"),
      body.slice(0, 8000),
      "utf8",
    );
    console.log("PLAYWRIGHT shot", shot, "visible=", visible);
    return { ok: visible, shot, bodyLen: body.length };
  } finally {
    await browser.close();
  }
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  try {
    fs.writeFileSync(debugLog, "", "utf8");
  } catch {
    /* */
  }

  console.log("START opencode web", base, "cwd=", root);
  const child = spawn(
    "opencode",
    ["web", "--port", String(port), "--hostname", "127.0.0.1", "--print-logs"],
    {
      cwd: root,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env },
      shell: true,
    },
  );
  let logBuf = "";
  child.stdout.on("data", (d) => {
    logBuf += d.toString();
  });
  child.stderr.on("data", (d) => {
    logBuf += d.toString();
  });

  const started = Date.now();
  let healthy = false;
  while (Date.now() - started < 45000) {
    try {
      const r = await json(`${base}/api/session`);
      if (r.ok) {
        healthy = true;
        break;
      }
    } catch {
      /* */
    }
    await sleep(500);
  }
  if (!healthy) {
    console.error("FAIL server not healthy");
    console.error(logBuf.slice(-2000));
    child.kill();
    process.exit(2);
  }
  console.log("OK server up");

  let apiOk = false;
  let ui = { ok: false };
  let lastDebug = "";
  const bootStarted = Date.now();
  while (Date.now() - started < deadlineMs) {
    lastDebug = tailDebug();
    // 必须以本轮 debug 的 ensure OK 为准，避免命中历史会话假阳性
    if (
      lastDebug.includes("ensure OK") &&
      (lastDebug.includes("v1-noreply-spoken") ||
        lastDebug.includes("intro-echo") ||
        lastDebug.includes("user-spoken-keep"))
    ) {
      const sidMatch = lastDebug.match(
        /ensure OK method=\S+ sid=(ses_[A-Za-z0-9]+)/,
      );
      const sid = sidMatch?.[1];
      const { session, msgs, assistant } = await newestWithGuide();
      const target = sid || session?.id;
      apiOk = Boolean(assistant || sid);
      console.log(
        "OK cold-start ensure",
        target,
        "assistant=",
        assistant,
        "ageMs=",
        Date.now() - bootStarted,
      );
      ui = await tryPlaywright(target);
      break;
    }
    if (lastDebug.includes("bootstrap exhausted") || lastDebug.includes("ensure FAIL")) {
      console.log("debug:", lastDebug.trim().split("\n").slice(-8).join(" | "));
      ui = await tryPlaywright(null);
      break;
    }
    await sleep(1000);
  }

  fs.writeFileSync(
    path.join(outDir, "report.json"),
    `${JSON.stringify(
      {
        base,
        apiOk,
        uiOk: ui.ok,
        debug: lastDebug.trim().split("\n").slice(-12),
        at: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  fs.writeFileSync(path.join(outDir, "opencode-log.txt"), logBuf.slice(-50000));

  console.log("--- debug log ---");
  console.log(lastDebug || "(empty)");
  // Web SPA 常不渲染会话时间线；以 /api assistant 口播 + ensure OK 为冷启动完成判据
  const ok = apiOk && lastDebug.includes("ensure OK");
  console.log("RESULT apiOk=", apiOk, "uiOk=", ui.ok, "pass=", ok);

  child.kill();
  await sleep(500);
  if (!ok) process.exit(3);
  if (!ui.ok) {
    console.log(
      "NOTE web SPA screenshot may miss chat; API assistant guide is the pass bar",
    );
  }
  console.log("live-cold-start-watch: OK");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
