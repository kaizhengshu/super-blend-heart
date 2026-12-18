// cdp-recon.mjs — 无依赖 CDP 巡检：控制台报错捕获 + 页面交互闭环驱动
import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const PORT = 9224;
const BASE = "http://127.0.0.1:8787";
const profile = path.join(os.tmpdir(), "cdp-recon-" + Date.now());
const proc = spawn(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let msgId = 0;
const pending = new Map();
let errors = [];

async function wsUrl() {
  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await r.json();
      const page = list.find((t) => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* retry */ }
    await sleep(300);
  }
  throw new Error("no CDP target");
}

const ws = new WebSocket(await wsUrl());
await new Promise((r) => (ws.onopen = r));
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const id = ++msgId;
    pending.set(id, { res, rej });
    ws.send(JSON.stringify({ id, method, params }));
  });
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id).res(m.result); pending.delete(m.id); return; }
  if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
    errors.push("console.error: " + m.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200));
  } else if (m.method === "Runtime.exceptionThrown") {
    errors.push("exception: " + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text || "").slice(0, 300));
  } else if (m.method === "Log.entryAdded" && m.params.entry.level === "error") {
    errors.push("log.error: " + (m.params.entry.text || "").slice(0, 200));
  } else if (m.method === "Network.loadingFailed") {
    errors.push("netfail: " + m.params.errorText);
  }
};
await send("Runtime.enable");
await send("Log.enable");
await send("Network.enable");
await send("Page.enable");

async function visit(label, path, wait = 6000) {
  errors = [];
  await send("Page.navigate", { url: BASE + path });
  await sleep(wait);
  const r = await send("Runtime.evaluate", { expression: "({url:location.href, text:document.body.innerText.slice(0,900)})", returnByValue: true });
  const v = r.result.value || {};
  console.log(`\n=== ${label} ===\nURL: ${v.url}\n报错: ${errors.length ? errors.slice(0, 8).join(" | ") : "无"}\n页面文本: ${(v.text || "").replace(/\n+/g, " · ").slice(0, 700)}`);
  return v;
}

const click = async (text, scope = "") => {
  const expr = scope === ".el-dialog"
    ? `(()=>{const dlgs=[...document.querySelectorAll('.el-dialog')].filter(d=>d.offsetParent!==null);const root=dlgs.length?dlgs[dlgs.length-1]:document;const bs=[...root.querySelectorAll('button')];const exact=bs.filter(x=>x.textContent.trim()===${JSON.stringify(text)});const b=exact.length?exact[exact.length-1]:bs.filter(x=>x.textContent.trim().includes(${JSON.stringify(text)})).pop();if(!b)return 'notfound';b.click();return 'clicked:'+b.textContent.trim();})()`
    : `(()=>{const root=${scope ? `document.querySelector(${JSON.stringify(scope)})` : "document"};const bs=[...(root?[...root.querySelectorAll('button')]:[])];const exact=bs.filter(x=>x.textContent.trim()===${JSON.stringify(text)});const b=exact.length?exact[exact.length-1]:bs.filter(x=>x.textContent.trim().includes(${JSON.stringify(text)})).pop();if(!b)return 'notfound';b.click();return 'clicked:'+b.textContent.trim();})()`;
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true });
  return r.result.value;
};

const setTextarea = async (value) => {
  await send("Runtime.evaluate", { expression: `(()=>{const el=document.querySelector('.el-dialog textarea')||document.querySelector('textarea');el.focus();return 'focused';})()`, returnByValue: true });
  await sleep(300);
  await send("Input.insertText", { text: value });
  await sleep(300);
  const back = await send("Runtime.evaluate", { expression: `(()=>{const el=document.querySelector('.el-dialog textarea')||document.querySelector('textarea');return el.value;})()`, returnByValue: true });
  console.log("textarea 当前值:", back.result.value);
};

try {
  const before = await (await fetch(BASE + "/api/v1/superagent/missions")).json();

  // 1) 模板页：报错 + 预览对话框 + 创建对话框
  await visit("编排模板", "/flows/templates");
  console.log("点预览:", await click("预览"));
  await sleep(1500);
  console.log("关预览(对话框内):", await click("关闭", ".el-dialog"));
  await sleep(500);
  console.log("点创建:", await click("创建"));
  await sleep(1200);
  let r = await send("Runtime.evaluate", { expression: "document.body.innerText.includes('创建 Mission')", returnByValue: true });
  console.log("创建对话框出现:", r.result.value);

  // 2) 真实创建 Mission（填需求 → 对话框内「创建」提交 → 应跳详情页）
  await setTextarea("闭环巡检：商品规格同步");
  await sleep(500);
  console.log("点创建(对话框内提交):", await click("创建", ".el-dialog"));
  await sleep(5000);
  r = await send("Runtime.evaluate", { expression: "location.pathname", returnByValue: true });
  console.log("跳转后路径:", r.result.value);

  const after = await (await fetch(BASE + "/api/v1/superagent/missions")).json();
  const created = (after.missions || []).find((m) => (m.title || "").includes("闭环巡检"));
  console.log("API 确认新 Mission:", created ? created.id + " status=" + created.status : "未找到");

  const detailPath = created ? `/flows/instances/${created.id}` : String(r.result.value || "");
  const detail = await visit("实例详情", detailPath, 7000);
  console.log("点手动 tick:", await click("手动 tick"));
  await sleep(3000);
  r = await send("Runtime.evaluate", { expression: "document.body.innerText.match(/tick 完成[^·]*/)", returnByValue: true });
  console.log("tick 反馈:", r.result.value ? r.result.value[0] : "(无)");
  console.log("点会话:", await click("会话"));
  await sleep(1500);
  r = await send("Runtime.evaluate", { expression: "document.body.innerText.includes('BH 侧留痕')", returnByValue: true });
  console.log("会话抽屉出现:", r.result.value);
  console.log("关会话:", await click("关闭", ".el-drawer"));
  await sleep(500);
  // 节点命令：填输入框 → 发送「状态」
  await send("Runtime.evaluate", {
    expression: `(()=>{const el=document.querySelector('input[placeholder*="状态/继续"]');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(el,'状态');el.dispatchEvent(new Event('input',{bubbles:true}));return 'filled';})()`,
    returnByValue: true,
  });
  await sleep(500);
  console.log("点发送:", await click("发送"));
  await sleep(2500);
  r = await send("Runtime.evaluate", { expression: "document.body.innerText.includes('状态=done')||document.body.innerText.includes('状态=pending')||document.body.innerText.includes('状态=queued')||document.body.innerText.includes('状态=waiting_window')||document.body.innerText.includes('状态=skipped')", returnByValue: true });
  console.log("命令反馈出现:", r.result.value);
  // 删除闭环
  console.log("点删除:", await click("删除"));
  await sleep(1200);
  console.log("确认删除:", await click("确定", ".el-message-box"));
  await sleep(3000);
  r = await send("Runtime.evaluate", { expression: "location.pathname", returnByValue: true });
  console.log("删除后路径:", r.result.value);
} catch (e) {
  console.log("FAIL:", e.message);
} finally {
  proc.kill();
  setTimeout(() => process.exit(0), 300);
}
