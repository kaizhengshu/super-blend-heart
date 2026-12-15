#!/usr/bin/env node
/**
 * 回归：批跑会话名必须等于执行编号（runId）。
 *
 * OC 1.18.19 实测：
 * - POST /session      会采纳 title；
 * - POST /api/session  静默忽略 title（回落 "New session - …"）；
 * - PATCH /session/:id 可改名；PATCH /api/session/:id 回退成 SPA 页面。
 * 旧实现先打 /api/session，导致会话名丢失、无法按 runId 检索。
 *
 * 运行：node verification/scripts/test-batch-session-title.mjs
 */
import assert from "node:assert/strict";
import http from "node:http";
import { createSession } from "../../tools/bh-batch-runner/opencode.mjs";

const DEFAULT_TITLE = "New session - 2026-01-01T00:00:00.000Z";

/**
 * 模拟 OC 1.18.19：/api/session 丢弃 title，/session 采纳；PATCH /session/:id 可改名。
 * @param {{ sessionDropsTitle?: boolean }} [opts]
 */
function createModernServer(opts = {}) {
  const sessionDropsTitle = opts.sessionDropsTitle === true;
  const calls = { session: 0, api: 0, patch: 0 };
  /** @type {Record<string, string>} */
  const titles = {};
  let seq = 0;
  const server = http.createServer((req, res) => {
    const p = new URL(req.url, "http://x").pathname;
    const json = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (p === "/session" && req.method === "POST") {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        calls.session += 1;
        const requested = JSON.parse(body || "{}").title || DEFAULT_TITLE;
        const id = `ses_mod_${++seq}`;
        titles[id] = sessionDropsTitle ? DEFAULT_TITLE : requested;
        json(200, { id, title: titles[id] });
      });
      return;
    }
    if (p === "/api/session" && req.method === "POST") {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        calls.api += 1;
        const id = `ses_api_${++seq}`;
        titles[id] = DEFAULT_TITLE;
        json(200, { data: { id, title: titles[id] } });
      });
      return;
    }
    const m = p.match(/^\/session\/([^/]+)$/);
    if (m && req.method === "PATCH") {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        calls.patch += 1;
        titles[m[1]] = JSON.parse(body || "{}").title || "";
        json(200, { id: m[1], title: titles[m[1]] });
      });
      return;
    }
    json(404, { error: "not found" });
  });
  return { server, calls, titles };
}

async function withServer(factory, fn) {
  const { server, calls, titles } = factory();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn(base, { calls, titles });
  } finally {
    server.close();
  }
}

// 1) 正常：/session 优先且标题被采纳，不触发 /api、不触发补改名
await withServer(createModernServer, async (base, { calls, titles }) => {
  const sid = await createSession(base, { title: "run-20260911-004742-713c39" });
  assert.equal(calls.session, 1, "/session 应被优先调用");
  assert.equal(calls.api, 0, "不应回退到 /api/session");
  assert.equal(calls.patch, 0, "标题已采纳时不应补改名");
  assert.equal(titles[sid], "run-20260911-004742-713c39", `会话名应为 runId，实为 ${titles[sid]}`);
  console.log("PASS batch session title: createSession 以 runId 命名（/session 优先）");
});

// 2) 兜底：建会话路由丢弃 title 时，显式 PATCH 补改名，仍保证会话名 = runId
await withServer(
  () => createModernServer({ sessionDropsTitle: true }),
  async (base, { calls, titles }) => {
    const sid = await createSession(base, { title: "run-20260911-005000-abcdef" });
    assert.equal(calls.patch, 1, "标题被丢弃时应补一次 PATCH 改名");
    assert.equal(titles[sid], "run-20260911-005000-abcdef", `补改名后会话名应为 runId，实为 ${titles[sid]}`);
    console.log("PASS batch session title: 建会话丢 title 时补 PATCH 改名");
  },
);

console.log("ALL PASS batch session title");
