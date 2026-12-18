import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { streamRongrongChat, cancelRongrongChat, readRongrongChat, readRongrongSession, clearRongrongChat } from '../../.opencode/lib/bh-agent-lib.js';

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-engine-cancel-'));
const sockets = new Set();
let events, userId, userText, startedAt, abortOkay = false, aborts = 0, offline = false, posts = 0;
const assistant = () => ({ info: { id: 'a', role: 'assistant', parentID: userId, sessionID: 's', time: { created: startedAt } }, parts: [{ id: 'p', type: 'text', text: '上游未经确认仍在继续的内容' }] });
const server = http.createServer(async (req, res) => {
  if (req.url === '/global/health') { res.writeHead(offline ? 503 : 200, { 'Content-Type': 'application/json' }); res.end('{}'); return; }
  if (req.url === '/session' && req.method === 'POST') { for await (const _ of req) { /* consume */ } res.setHeader('Content-Type', 'application/json'); res.end('{"id":"s","title":"bh-rongrong"}'); return; }
  if (req.url.endsWith('/agent')) { res.writeHead(204); res.end(); return; }
  if (req.url === '/session/s' || req.url === '/api/session/s') { res.setHeader('Content-Type', 'application/json'); res.end('{"id":"s"}'); return; }
  if (req.url === '/session/s/message' || req.url === '/api/session/s/message') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(!userId ? [] : [{ info: { id: userId, role: 'user', sessionID: 's', time: { created: startedAt } }, parts: [{ id: 'u', type: 'text', text: userText }] }, assistant()])); return;
  }
  if (req.url === '/event') { events = res; res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': connected\n\n'); return; }
  if (req.url === '/session/s/prompt_async') {
    let body = ''; for await (const chunk of req) body += chunk;
    const request = JSON.parse(body); userId = request.messageID; userText = request.parts[0].text; startedAt = Date.now(); posts++;
    const row = assistant();
    events.write(`data: ${JSON.stringify({ type: 'message.updated', properties: { info: row.info } })}\n\n`);
    events.write(`data: ${JSON.stringify({ type: 'message.part.updated', properties: { part: { id: 'p', type: 'text', text: '收到的半截', messageID: 'a', sessionID: 's' } } })}\n\n`);
    res.writeHead(204); res.end(); return;
  }
  if (req.url === '/session/s/abort') { aborts++; res.writeHead(abortOkay ? 200 : 503); res.end(abortOkay ? 'true' : 'false'); return; }
  res.writeHead(404); res.end();
});
server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
const oldStub = process.env.BH_BATCH_STUB;
try {
  process.env.BH_BATCH_STUB = '1';
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  fs.mkdirSync(path.join(fixture, 'control/batch'), { recursive: true });
  fs.writeFileSync(path.join(fixture, 'control/batch/runner.yaml'), `opencode:\n  url: http://127.0.0.1:${server.address().port}\n  startupTimeoutMs: 500\n`);
  let stopping;
  const result = streamRongrongChat(fixture, '请自然聊聊今天', { requestId: 'first', signal: new AbortController().signal, onEvent(type) { if (type === 'delta' && !stopping) stopping = cancelRongrongChat(fixture, 'first'); } }).then(value => ({ value }), error => ({ error }));
  const failed = await result;
  assert.equal(failed.error?.code, 'cancel_unconfirmed');
  const cancellation = await stopping;
  assert.equal(cancellation.ok, false); assert.equal(cancellation.busy, true); assert.equal(cancellation.code, 'cancel_unconfirmed'); assert.equal(aborts, 1);
  assert.equal(readRongrongSession(fixture).chatTurn.needsAbortConfirmation, true);
  await assert.rejects(streamRongrongChat(fixture, '记住：不能绕过门禁', { requestId: 'blocked', signal: new AbortController().signal, onEvent() {} }), /正在回复|停止尚未确认/);
  const frozen = await readRongrongChat(fixture);
  assert.equal(frozen.busy, true); assert.equal(frozen.requestId, 'first'); assert.equal(frozen.reply, '收到的半截'); assert.equal(frozen.code, 'cancel_unconfirmed');
  assert.equal(frozen.userText, '请自然聊聊今天'); assert.ok(frozen.startedAt > 0);
  assert.ok(frozen.messages.filter(x => x.requestId === 'first').length === 2);
  assert.throws(() => clearRongrongChat(fixture), error => error.status === 409);
  assert.ok(!frozen.messages.some(x => x.text.includes('未经确认仍在继续')));
  console.log('PASS failed upstream abort preserves a durable busy gate and freezes the displayed partial reply');
  offline = true;
  assert.equal((await readRongrongChat(fixture)).busy, true);
  offline = false;
  const ignored = await cancelRongrongChat(fixture, 'stale-request'); assert.equal(ignored.cancelled, false); assert.equal(aborts, 1);
  const retry = await cancelRongrongChat(fixture, 'first'); assert.equal(retry.ok, false); assert.equal(aborts, 2);
  console.log('PASS disconnection and a failed cancellation retry cannot unlock or cancel a different request');
  // New module instance simulates the engine after a service restart, with no in-memory active map.
  const restarted = await import(new URL('../../.opencode/lib/bh-agent-lib.js?cancel-restart-test', import.meta.url).href);
  await assert.rejects(restarted.streamRongrongChat(fixture, '记住：重启也不绕过门禁', { requestId: 'blocked2', signal: new AbortController().signal, onEvent() {} }), error => error.code === 'cancel_unconfirmed');
  assert.equal((await restarted.readRongrongChat(fixture)).busy, true);
  assert.throws(() => restarted.clearRongrongChat(fixture), error => error.status === 409);
  abortOkay = true;
  const confirmed = await restarted.cancelRongrongChat(fixture, 'first'); assert.equal(confirmed.ok, true); assert.equal(confirmed.cancelled, true); assert.equal(confirmed.busy, false);
  assert.equal(readRongrongSession(fixture).chatTurn.needsAbortConfirmation, false);
  const local = await restarted.streamRongrongChat(fixture, '记住：现在确认停止了', { requestId: 'after-confirmed', signal: new AbortController().signal, onEvent() {} });
  assert.equal(local.status, 'done'); assert.equal(posts, 1);
  console.log('PASS restart cannot bypass an unconfirmed stop; only a successful upstream confirmation admits another turn');
} finally {
  if (oldStub === undefined) delete process.env.BH_BATCH_STUB; else process.env.BH_BATCH_STUB = oldStub;
  for (const socket of sockets) socket.destroy();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(fixture, { recursive: true, force: true });
}
