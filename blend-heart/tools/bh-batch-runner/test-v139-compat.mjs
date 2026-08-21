/**
 * OpenCode 旧版（1.3.9 及同类 /session/* 服务端）兼容性验证
 *
 * 旧版服务端没有 /api/session/* 与 /session/:id/agent：
 * - createSession 应回退到 POST /session；
 * - switchSessionAgent 应判定不可用（返回 false，不抛错）；
 * - postUserMessage 应回退到 POST /session/:id/prompt_async（body 用 flat parts），
 *   再通过 GET /session/:id/message 轮询确认落位；无 prompt_async 时兜底同步 POST /session/:id/message；
 * - 发消息失败时 runOpencodeAgent 仍把 sessionId 写回 run 记录（详情页可关联会话）。
 *
 * 运行：node tools/bh-batch-runner/test-v139-compat.mjs
 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const RUNNER_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(RUNNER_DIR, "../..");

function json(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

/** 旧版服务端：无 /api/*，无 /session/:id/agent；message 列表为普通数组 */
function createLegacyServer({ failPrompt = false, noPromptAsync = false } = {}) {
  /** @type {any[]} */
  const messages = [];
  const calls = { promptAsync: 0, sessionCreated: 0 };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const p = url.pathname;
    if (p === "/doc") return json(res, 200, { openapi: "3.1.0" });
    if (p.startsWith("/api/")) return json(res, 404, { error: "route not found" });
    if (p === "/session" && req.method === "POST") {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        calls.sessionCreated += 1;
        const title = JSON.parse(body || "{}").title || "";
        json(res, 200, { id: "ses_v139_mock", title });
      });
      return;
    }
    if (p === "/session/status" && req.method === "GET") return json(res, 200, {});
    const m = p.match(/^\/session\/([^/]+)\/(\w+)$/);
    if (m) {
      const action = m[2];
      if (action === "agent") return json(res, 404, { error: "no agent route in legacy" });
      if (action === "prompt_async" && req.method === "POST") {
        if (noPromptAsync) return json(res, 404, { error: "route not found" });
        let body = "";
        req.on("data", (d) => (body += d));
        req.on("end", () => {
          calls.promptAsync += 1;
          if (failPrompt) return json(res, 500, { error: "boom" });
          const parsed = JSON.parse(body);
          if (parsed.agent !== "build") return json(res, 400, { error: "bad agent" });
          messages.push({
            id: "msg_1",
            info: { role: "user", time: { created: Date.now() } },
            parts: [{ type: "text", text: parsed.parts?.[0]?.text }],
          });
          setTimeout(() => {
            messages.push({
              id: "msg_2",
              info: { role: "assistant", finish: "stop", time: { created: Date.now(), completed: Date.now() + 1 } },
              parts: [{ type: "text", text: "OK done" }],
            });
          }, 50);
          res.writeHead(204, { "content-type": "application/json" });
          res.end();
        });
        return;
      }
      if (action === "message" && req.method === "POST") {
        let body = "";
        req.on("data", (d) => (body += d));
        req.on("end", () => {
          const parsed = JSON.parse(body);
          if (parsed.agent !== "build") return json(res, 400, { error: "bad agent" });
          if (failPrompt) return json(res, 500, { error: "boom" });
          res.writeHead(200, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              info: { role: "assistant", finish: "stop", time: { created: Date.now(), completed: Date.now() } },
              parts: [{ type: "text", text: `sync reply to ${parsed.parts?.[0]?.text || ""}` }],
            }),
          );
        });
        return;
      }
      if (action === "message" && req.method === "GET") return json(res, 200, messages);
    }
    json(res, 404, { error: "not found" });
  });
  return { server, calls, messages };
}

async function withServer(factory, fn) {
  const { server, calls, messages } = factory();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  try {
    return await fn(`http://127.0.0.1:${port}`, { calls, messages });
  } finally {
    server.close();
  }
}

const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

// 1) 旧版服务端：create / switch / prompt_async / message fetch 全链路
await withServer(createLegacyServer, async (base, { calls }) => {
  const { createSession, switchSessionAgent, postUserMessage, fetchSessionMessages } = await import("./opencode.mjs");

  const sid = await createSession(base, { title: "v139-test" });
  assert(sid === "ses_v139_mock", `createSession fallback failed: ${sid}`);
  assert(calls.sessionCreated === 1, "legacy POST /session not called");

  const switched = await switchSessionAgent(base, sid, "build");
  assert(switched === false, `switchSessionAgent should report unavailable on legacy, got ${switched}`);

  const r = await postUserMessage(base, sid, "build", "请执行任务 v139-compat 验证");
  assert(r.ok, `postUserMessage failed: ${JSON.stringify(r)}`);
  assert(calls.promptAsync === 1, "legacy prompt_async not called");

  await new Promise((s) => setTimeout(s, 200));
  const msgs = await fetchSessionMessages(base, sid);
  const blob = JSON.stringify(msgs);
  assert(blob.includes("v139-compat 验证"), "message not found via legacy GET");
  assert(blob.includes("OK done"), "assistant message missing");
  console.log("PASS v1.3.9-compat: createSession fallback / switch unavailable / prompt_async post / message fetch");
});

// 2) 无 prompt_async 的旧版变体：应兜底到同步 POST /session/:id/message
await withServer(
  () => createLegacyServer({ noPromptAsync: true }),
  async (base) => {
    const { createSession, postUserMessage } = await import("./opencode.mjs");
    const sid = await createSession(base, { title: "v139-sync-test" });
    const r = await postUserMessage(base, sid, "build", "sync-only 验证");
    assert(r.ok, `sync fallback postUserMessage failed: ${JSON.stringify(r)}`);
    console.log("PASS v1.3.9-compat: sync POST /session/:id/message 兜底正常");
  },
);

// 3) 发消息彻底失败时，runOpencodeAgent 仍把 sessionId 写回 run 记录
await withServer(
  () => createLegacyServer({ failPrompt: true }),
  async (base) => {
    const { runOpencodeAgent } = await import("./opencode.mjs");
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bh-v139-"));
    const cfgDir = path.join(tmp, "control", "batch");
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.writeFileSync(
      path.join(cfgDir, "runner.yaml"),
      `runner_version: 1\n\nopencode:\n  url: ${base}\n  startupTimeoutMs: 10000\n  pollIntervalMs: 200\n  pollMaxMs: 3000\n  idleConfirmMs: 10000\n  completionMaxAsks: 1\n\nwebhook:\n  maxRetries: 1\n  retryDelayMs: 1000\n`,
      "utf8",
    );
    fs.writeFileSync(
      path.join(cfgDir, "scheduler.yaml"),
      "scheduler_version: 1\nheartbeatIntervalMs: 30000\n",
      "utf8",
    );
    const runId = "run-v139-fail-" + Date.now();
    const runsLib = await import(pathToFileURL(path.join(ROOT, ".opencode/lib/bh-batch-runs-lib.js")).href);
    runsLib.writeRun(tmp, { id: runId, jobId: "job-x", status: "queued", trigger: "manual", startedAt: new Date().toISOString(), attempt: 1 });
    try {
      const logs = [];
      let caught = null;
      try {
        await runOpencodeAgent(tmp, {
          agentId: "build",
          prompt: "test prompt",
          sessionMode: "new",
          runId,
          log: (s) => logs.push(s),
          pollIntervalMs: 200,
          pollMaxMs: 3000,
        });
      } catch (e) {
        caught = e;
      }
      assert(caught, "runOpencodeAgent should throw on post failure");
      assert(String(caught.message).includes("postPrompt failed"), `unexpected error: ${caught.message}`);
      const run = runsLib.readRun(tmp, runId);
      assert(run?.sessionId === "ses_v139_mock", `sessionId not written to run record: ${run?.sessionId}`);
      console.log("PASS v1.3.9-compat: post failure 仍把 sessionId 写回 run 记录（详情页可关联会话）");
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  },
);
