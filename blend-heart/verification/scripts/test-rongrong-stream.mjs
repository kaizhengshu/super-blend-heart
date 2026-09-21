import assert from "node:assert/strict";
import http from "node:http";
import { streamOpencodeChat } from "../../tools/bh-batch-runner/opencode-chat-stream.mjs";
import { streamRongrongChat } from "../../bh-web/src/api.js";

let eventResponse;
let aborted = 0;
let completed = false;
let mode = "normal";
const sockets = new Set();
const emit = (type, properties) => eventResponse.write(`data: ${JSON.stringify({ type, properties })}\r\n\r\n`);
const server = http.createServer(async (req, res) => {
  if (req.url === "/event") {
    eventResponse = res;
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(': connected\r\n\r\n');
    return;
  }
  if (req.url.endsWith("/abort")) { aborted++; res.end("true"); return; }
  if (req.url.endsWith("/prompt_async")) {
    let body = ""; for await (const chunk of req) body += chunk;
    const { messageID } = JSON.parse(body);
    if (mode === "reject") { res.writeHead(503); res.end(); return; }
    const info = { id: "assistant", sessionID: "s", role: "assistant", parentID: messageID, time: { created: 1 } };
    emit("message.updated", { info });
    emit("message.part.updated", { part: { id: "r", messageID: "assistant", sessionID: "s", type: "reasoning", text: "hidden" } });
    emit("message.part.updated", { part: { id: "x", messageID: "assistant", sessionID: "other", type: "text", text: "wrong session" } });
    emit("message.updated", { info: { ...info, id: "old", parentID: "old-user" } });
    emit("message.part.updated", { part: { id: "old-text", messageID: "old", sessionID: "s", type: "text", text: "old reply" } });
    emit("message.part.updated", { part: { id: "p", messageID: "assistant", sessionID: "s", type: "text", text: "你" } });
    // A text event arrives BEFORE prompt acceptance, and completion stays unresolved.
    await new Promise((resolve) => setTimeout(resolve, 40));
    res.writeHead(204); res.end();
    if (mode === "disconnect") { eventResponse.end(); return; }
    if (mode !== "normal") return;
    emit("message.part.delta", { sessionID: "s", messageID: "assistant", partID: "p", field: "text", delta: "好🙂" });
    emit("message.part.updated", { part: { id: "p", messageID: "assistant", sessionID: "s", type: "text", text: "你好🙂" } });
    await new Promise((resolve) => setTimeout(resolve, 40));
    completed = true;
    emit("message.updated", { info: { ...info, finish: "stop", time: { created: 1, completed: 2 } } });
    return;
  }
  if (req.url === "/api/v1/agent/chat/stream") {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    if (mode === "frontend-error") { res.end('event: error\ndata: {"message":"test error"}\n\n'); return; }
    if (mode === "frontend-eof") { res.end(': heartbeat\n\n'); return; }
    const bytes = Buffer.from('event: delta\r\ndata: {"text":"中文🙂"}\r\n\r\n: heartbeat\n\nevent: done\ndata: {"reply":"中文🙂","status":"done"}\n\n');
    for (const byte of bytes) res.write(Buffer.from([byte]));
    // Client must finish at done without waiting for EOF.
    return;
  }
  res.writeHead(404); res.end();
});
server.on("connection", (socket) => { sockets.add(socket); socket.on("close", () => sockets.delete(socket)); });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const realFetch = globalThis.fetch;
try {
  const chunks = [];
  const result = await streamOpencodeChat({ base, sessionId: "s", text: "hello", onEvent: (type, data) => {
    if (type === "delta") { assert.equal(completed, false); chunks.push(data.text); }
  } });
  assert.deepEqual(chunks, ["你", "你好🙂"]);
  assert.equal(result.reply, "你好🙂");
  assert.equal(aborted, 0);
  console.log("PASS incremental events precede completion; snapshots dedupe; reasoning/other session/old turn excluded");

  mode = "cancel";
  const ac = new AbortController();
  await assert.rejects(streamOpencodeChat({ base, sessionId: "s", text: "cancel", signal: ac.signal,
    onEvent: (type) => { if (type === "delta") ac.abort(); },
  }), { name: "AbortError" });
  assert.equal(aborted, 1);
  const before = aborted;
  await assert.rejects(streamOpencodeChat({ base, sessionId: "s", text: "early", signal: AbortSignal.abort(), onEvent() {} }), { name: "AbortError" });
  assert.equal(aborted, before);
  console.log("PASS cancellation aborts upstream once; cancellation before sending never posts");

  mode = "disconnect";
  await assert.rejects(streamOpencodeChat({ base, sessionId: "s", text: "disconnect", onEvent() {} }), /连接已断开/);
  mode = "reject";
  await assert.rejects(streamOpencodeChat({ base, sessionId: "s", text: "reject", onEvent() {} }), /503/);
  mode = "stall";
  await assert.rejects(streamOpencodeChat({ base, sessionId: "s", text: "stall", idleTimeoutMs: 100, onEvent() {} }), /未收到回复进展/);
  console.log("PASS disconnect, prompt rejection and inactivity timeout release resources");

  globalThis.fetch = (input, options) => realFetch(String(input).startsWith("/api/") ? base + input : input, options);
  mode = "frontend";
  const received = [];
  assert.equal((await streamRongrongChat("hello", { onDelta: (text) => received.push(text) })).reply, "中文🙂");
  assert.deepEqual(received, ["中文🙂"]);
  mode = "frontend-error";
  await assert.rejects(streamRongrongChat("hello"), /test error/);
  mode = "frontend-eof";
  await assert.rejects(streamRongrongChat("hello"), /连接已断开/);
  console.log("PASS browser protocol: UTF-8/CRLF fragmented packets, done before EOF, explicit errors and missing terminal");
} finally {
  globalThis.fetch = realFetch;
  for (const socket of sockets) socket.destroy();
  await new Promise((resolve) => server.close(resolve));
}
