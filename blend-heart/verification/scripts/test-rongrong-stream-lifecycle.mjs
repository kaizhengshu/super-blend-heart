import assert from 'node:assert/strict';
import http from 'node:http';
import { streamOpencodeChat } from '../../tools/bh-batch-runner/opencode-chat-stream.mjs';

let mode, events, userId, posts, subscriptions, stops, finished;
const sockets = new Set(), timers = new Set();
const info = done => ({ id: 'a', role: 'assistant', parentID: userId, sessionID: 's', time: { created: 1, ...(done ? { completed: 2 } : {}) }, ...(done ? { finish: 'stop' } : {}) });
const part = (text, id = 'p') => ({ id, type: 'text', messageID: 'a', sessionID: 's', text });
const emit = (type, properties) => { if (!events?.destroyed) events.write(`data: ${JSON.stringify({ type, properties })}\n\n`); };
const later = (fn, ms) => { const timer = setTimeout(() => { timers.delete(timer); fn(); }, ms); timers.add(timer); };
const server = http.createServer(async (req, res) => {
  if (req.url === '/event') {
    subscriptions++; events = res;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': ready\n\n');
    if (mode === 'tcp' && subscriptions === 2) later(() => { finished = true; emit('message.updated', { info: info(true) }); }, 20);
    return;
  }
  if (req.url === '/session/s/abort') { stops++; res.writeHead(mode === 'abort-http' ? 503 : 200); res.end(mode === 'abort-false' ? 'false' : 'true'); return; }
  if (req.url === '/session/s/message') {
    if (mode === 'final-auth') { res.writeHead(401); res.end('{}'); return; }
    if (mode === 'final-down') { res.writeHead(503); res.end('{}'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    const parts = mode === 'order' ? [part('第一段', 'z'), part('第二段', 'a')] : [part(finished ? '完整回复' : '已开始')];
    res.end(JSON.stringify([{ info: info(finished), parts }])); return;
  }
  if (req.url === '/session/s/prompt_async') {
    let body = ''; for await (const chunk of req) body += chunk;
    const payload = JSON.parse(body); userId = payload.messageID; posts++;
    assert.equal(payload.system, 'test-system');
    emit('message.updated', { info: info(false) });
    if (mode === 'protocol') events.write('data: {bad-json}\n\n');
    else {
      emit('message.part.updated', { part: part('已开始') });
      if (mode === 'tcp') later(() => events.destroy(), 30);
      else if (!mode.startsWith('abort')) later(() => { finished = true; emit('message.updated', { info: info(true) }); }, 30);
    }
    res.writeHead(204); res.end(); return;
  }
  res.writeHead(404); res.end();
});
server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
function reset(next) { mode = next; posts = 0; subscriptions = 0; stops = 0; finished = false; }
const request = options => streamOpencodeChat({ base, sessionId: 's', text: 'hello', system: 'test-system', ...options });
try {
  reset('protocol');
  await assert.rejects(request(), error => error.code === 'protocol_error'); assert.equal(stops, 1);
  console.log('PASS malformed SSE fails explicitly and stops its accepted upstream turn');
  for (const next of ['abort-http', 'abort-false']) {
    reset(next); const controller = new AbortController(); const text = [];
    await assert.rejects(request({ signal: controller.signal, onEvent(type, data) { if (type === 'delta') { text.push(data.text); controller.abort(); } } }), error => error.code === 'cancel_unconfirmed' && error.abortConfirmed === false && error.sessionId === 's');
    assert.deepEqual(text, ['已开始']); assert.equal(stops, 1);
  }
  console.log('PASS failed HTTP and false-body abort responses cannot claim cancellation success');
  reset('final-auth');
  await assert.rejects(request(), error => error.code === 'auth_error'); assert.equal(stops, 1);
  reset('final-down');
  await assert.rejects(request({ reconcileTimeoutMs: 20 }), error => error.code === 'reconcile_error'); assert.equal(stops, 1);
  console.log('PASS final reconciliation authentication and availability failures retain explicit error codes');
  reset('tcp');
  const recovered = await request(); assert.equal(recovered.reply, '完整回复'); assert.equal(posts, 1); assert.equal(subscriptions, 2); assert.equal(stops, 0);
  console.log('PASS hard TCP disconnection reconnects the subscription without replaying its prompt');
  reset('order');
  assert.equal((await request()).reply, '第一段\n\n第二段'); assert.equal(posts, 1);
  console.log('PASS final persisted part order wins over identifier and event arrival order');
} finally {
  for (const timer of timers) clearTimeout(timer);
  for (const socket of sockets) socket.destroy();
  await new Promise(resolve => server.close(resolve));
}
