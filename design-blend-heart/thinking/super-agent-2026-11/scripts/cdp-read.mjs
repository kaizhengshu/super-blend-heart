#!/usr/bin/env node
/**
 * 通过 CDP 读取"调研专用 Chrome"当前页的正文。
 * 依赖: Chrome 由 start-research-chrome.bat 启动（独立 profile + 9333 端口）。
 *
 * 用法:
 *   node cdp-read.mjs                 # 读当前标签页
 *   node cdp-read.mjs <url>           # 先导航再读
 *   node cdp-read.mjs <url> --port 9333
 */
const args = process.argv.slice(2);
let url = args[0] && !args[0].startsWith("--") ? args[0] : "";
let port = 9333;
const pi = args.indexOf("--port");
if (pi >= 0) port = Number(args[pi + 1] || 9333);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  let list;
  try {
    list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  } catch {
    throw new Error(
      `连不上 127.0.0.1:${port}。先运行 start-research-chrome.bat 并保持窗口打开。`,
    );
  }
  const page = list.find((t) => t.type === "page");
  if (!page) throw new Error("没有可用的标签页");

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = () => rej(new Error("WebSocket 连接失败"));
  });

  let seq = 0;
  const pending = new Map();
  let loadResolve = null;
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
    }
    if (msg.method === "Page.loadEventFired" && loadResolve) {
      loadResolve();
      loadResolve = null;
    }
  };
  const send = (method, params = {}) =>
    new Promise((res, rej) => {
      const id = ++seq;
      pending.set(id, { res, rej });
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send("Page.enable");
  if (url) {
    const loaded = new Promise((r) => (loadResolve = r));
    await send("Page.navigate", { url });
    await Promise.race([loaded, sleep(20000)]);
    await sleep(1500); // 给前端渲染/接口请求留一点时间
  }

  const r = await send("Runtime.evaluate", {
    expression:
      'JSON.stringify({title:document.title||"",url:location.href,text:document.body?document.body.innerText:""})',
    returnByValue: true,
    awaitPromise: false,
  });
  const data = JSON.parse(r.result.value || "{}");
  console.log(`URL: ${data.url}`);
  console.log(`TITLE: ${data.title}`);
  console.log("---");
  console.log(data.text || "(空)");
  ws.close();
}

main().catch((e) => {
  console.error("ERR", e.message);
  process.exit(1);
});
