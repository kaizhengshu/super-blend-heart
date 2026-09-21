#!/usr/bin/env node
/**
 * 连接解析链 + postUserMessage 自动补建会话 smoke
 * cd blend-heart && node verification/scripts/test-batch-connect-fixes.mjs
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveOpencodeBaseUrl } from "../../.opencode/lib/bh-batch-runner-config-lib.js";
import {
  createSession,
  postUserMessage,
} from "../../tools/bh-batch-runner/opencode.mjs";

let fail = 0;
function ok(name, cond) {
  if (cond) console.log("  ✓", name);
  else {
    console.log("  ✗", name);
    fail++;
  }
}

console.log("test-batch-connect-fixes\n");

const realMode = "0";
const prevStub = process.env.BH_BATCH_STUB;

/** @type {string[]} */
const tmpRoots = [];
function tmpRoot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bh-link-test-"));
  fs.mkdirSync(path.join(dir, "control/batch"), { recursive: true });
  tmpRoots.push(dir);
  return dir;
}
function writeLink(root, obj) {
  fs.writeFileSync(
    path.join(root, "control/batch/opencode-link.json"),
    `${JSON.stringify(obj, null, 2)}\n`,
    "utf8",
  );
}
function writeRunner(root, url) {
  fs.writeFileSync(
    path.join(root, "control/batch/runner.yaml"),
    `# test runner\nopencode:\n  url: ${url}\n`,
    "utf8",
  );
}

// ─── 连接解析链（实连模式：进程内 URL → link lastPort → runner.yaml） ───
{
  process.env.BH_BATCH_STUB = realMode;
  const r1 = tmpRoot();
  writeLink(r1, { enabled: true, lastPort: 61234, at: "2026-08-21T00:00:00.000Z" });
  writeRunner(r1, "http://127.0.0.1:4096");
  const a = await resolveOpencodeBaseUrl(r1);
  ok("实连+link 存活 → 返回 link lastPort", a === "http://127.0.0.1:61234");

  const r2 = tmpRoot();
  writeLink(r2, { enabled: false, lastPort: 61234, at: "2026-08-21T00:00:00.000Z" });
  writeRunner(r2, "http://127.0.0.1:4096");
  const b = await resolveOpencodeBaseUrl(r2);
  ok("实连+link 已关闭 → 兜底 runner.yaml", b === "http://127.0.0.1:4096");

  const r3 = tmpRoot();
  writeRunner(r3, "http://127.0.0.1:4096");
  const c = await resolveOpencodeBaseUrl(r3);
  ok("实连+无 link → 兜底 runner.yaml", c === "http://127.0.0.1:4096");

  process.env.BH_BATCH_STUB = "1";
  const d = await resolveOpencodeBaseUrl(r1);
  ok("stub 模式 → runner.yaml url", d === "http://127.0.0.1:4096");
}

// ─── postUserMessage 404 自动补建会话（本地 stub opencode） ───
{
  /** @type {Map<string, Array<{ text: string }>>} */
  const sessions = new Map();
  /** @type {Set<string>} 模拟 200 + route_absent 错误体的“会话存在但路由缺失” */
  const poison = new Set();
  let seq = 0;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    const mCreate = u.pathname === "/api/session" && req.method === "POST";
    const mPrompt = u.pathname.match(/^\/api\/session\/([^/]+)\/prompt$/);
    const mPromptSpa = u.pathname.match(/^\/session\/([^/]+)\/prompt$/);
    const mMessages = u.pathname.match(/^\/api\/session\/([^/]+)\/message$/);
    const json = (code, obj) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    if (mCreate) {
      const id = `ses_stub_${++seq}`;
      sessions.set(id, []);
      json(200, { data: { id } });
      return;
    }
    if (mPrompt && req.method === "POST") {
      const id = mPrompt[1];
      if (!sessions.has(id)) {
        json(404, { error: "session not found" });
        return;
      }
      if (poison.has(id)) {
        json(200, { error: { code: "route_absent", message: "no route to agent" } });
        return;
      }
      let body = "";
      req.on("data", (c) => (body += String(c)));
      req.on("end", () => {
        try {
          const j = JSON.parse(body);
          const text = String(j.prompt?.text || j.parts?.[0]?.text || "");
          sessions.get(id).push({ text });
        } catch {
          /* ignore */
        }
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end();
      });
      return;
    }
    if (mPromptSpa && req.method === "POST") {
      // 部分版本 /session/:id/prompt 不存在时回退成 SPA 页面：HTTP 200 但未生效
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<!doctype html><html><head><title>OpenCode</title></head><body>spa</body></html>");
      return;
    }
    if (mMessages && req.method === "GET") {
      const id = mMessages[1];
      if (!sessions.has(id)) {
        json(404, { error: "session not found" });
        return;
      }
      json(200, { data: sessions.get(id) });
      return;
    }
    json(404, { error: "not_found" });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  try {
    let prepared = null;
    const r = await postUserMessage(base, "ses_missing_stub", "build", "你好，请继续", undefined, undefined, (id) => {
      prepared = id;
      ok("补建会话在首次消息前绑定技能", sessions.has(id) && sessions.get(id).length === 0);
    });
    ok("补建回调绑定的是新 session", prepared === r.sessionId);
    ok("404 后自动新建会话并重发成功", r?.ok === true && r?.recreated === true);
    ok("返回新 sessionId", Boolean(r?.sessionId) && r.sessionId !== "ses_missing_stub");
    const msgs = sessions.get(r.sessionId) || [];
    ok(
      "新会话收到原 prompt",
      msgs.some((m) => String(m.text).includes("你好，请继续")),
    );

    const sid = await createSession(base, { title: "bh-test" });
    const ok1 = await postUserMessage(base, sid, "build", "hello");
    ok("已有会话正常发送", ok1?.ok === true && ok1.sessionId === sid);
    ok("已有会话不触发重建", ok1?.recreated !== true);

    // 200 + route_absent 错误体：会话存在但 prompt 未被路由 → 自动补建
    sessions.set("ses_poison_route_absent", []);
    poison.add("ses_poison_route_absent");
    const r2 = await postUserMessage(base, "ses_poison_route_absent", "build", "你好，路由缺失");
    ok("200 route_absent 后自动新建会话并重发成功", r2?.ok === true && r2?.recreated === true);
    ok(
      "route_absent 重发落在新会话",
      Boolean(r2?.sessionId) && r2.sessionId !== "ses_poison_route_absent",
    );
    const msgs2 = sessions.get(r2.sessionId) || [];
    ok(
      "新会话收到 route_absent 重发 prompt",
      msgs2.some((m) => String(m.text).includes("路由缺失")),
    );

    // 200 + SPA 兜底 HTML：/api 404 + /session 200 HTML → 自动补建
    const r3 = await postUserMessage(base, "ses_spa_missing", "build", "你好，SPA 兜底");
    ok("200 SPA 兜底后自动新建会话并重发成功", r3?.ok === true && r3?.recreated === true);
    const msgs3 = sessions.get(r3.sessionId) || [];
    ok(
      "新会话收到 SPA 兜底重发 prompt",
      msgs3.some((m) => String(m.text).includes("SPA 兜底")),
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

for (const dir of tmpRoots) {
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}
if (prevStub == null) delete process.env.BH_BATCH_STUB;
else process.env.BH_BATCH_STUB = prevStub;

if (fail) {
  console.error(`\ntest-batch-connect-fixes: FAIL (${fail})`);
  process.exit(1);
}
console.log("\ntest-batch-connect-fixes: OK");
