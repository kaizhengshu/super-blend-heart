import assert from 'node:assert/strict';
import http from 'node:http';
import { streamOpencodeChat } from '../../tools/bh-batch-runner/opencode-chat-stream.mjs';

let mode, eventResponse, userId, finished, subscriptions, posts, aborted, finalText;
const sockets = new Set();
const tasks = new Set();
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const info = (id = 'a', done = false) => ({ id, sessionID: 's', role: 'assistant', parentID: userId, time: { created: 1, ...(done ? { completed: 2 } : {}) }, ...(done ? { finish: 'stop' } : {}) });
const part = (text, id = 'p', messageID = 'a', type = 'text') => ({ id, messageID, sessionID: 's', type, text });
function emit(type, properties) { if (!eventResponse?.destroyed) eventResponse.write(`data: ${JSON.stringify({ type, properties })}\n\n`); }
const message = (id, text, done) => ({ info: info(id, done), parts: [part(text, `${id}-text`, id)] });
function snapshot() {
  if (mode === 'tools' && !finished) return [{ info: { ...info('a'), finish: 'tool-calls' }, parts: [part('正在整理', 'p', 'a')] }];
  if (mode === 'tools') return [{ info: { ...info('a'), finish: 'tool-calls', time: { created: 1, completed: 2 } }, parts: [part('正在整理', 'p', 'a')] }, message('b', finalText, true)];
  return [message('a', finalText, finished)];
}
async function produce() {
  emit('message.updated', { info: info() });
  if (mode === 'before-part') {
    emit('message.part.delta', { sessionID: 's', messageID: 'a', partID: 'p', field: 'text', delta: '先' });
    emit('message.part.updated', { part: part('') });
    await pause(25);
    emit('message.part.delta', { sessionID: 's', messageID: 'a', partID: 'p', field: 'text', delta: '到' });
    await pause(25);
    finished = true;
    emit('message.updated', { info: info('a', true) });
  } else if (mode === 'final') {
    emit('message.part.updated', { part: part('尾') });
    await pause(25);
    finished = true;
    // Authoritative message data contains a final text part absent from SSE.
    emit('message.updated', { info: info('a', true) });
  } else if (mode === 'tools') {
    emit('message.part.updated', { part: part('正在整理') });
    for (let i = 0; i < 5; i++) {
      emit('message.part.updated', { part: { id: 'tool', messageID: 'a', sessionID: 's', type: 'tool', tool: 'read', state: { status: 'running', title: `读取资料${i}`, input: { secret: 'DO_NOT_RENDER_INPUT' }, output: 'DO_NOT_RENDER_OUTPUT' } } });
      await pause(60);
    }
    emit('message.part.updated', { part: { id: 'tool', messageID: 'a', sessionID: 's', type: 'tool', tool: 'read', state: { status: 'completed', output: 'DO_NOT_RENDER_OUTPUT' } } });
    emit('message.updated', { info: { ...info(), finish: 'tool-calls', time: { created: 1, completed: 2 } } });
    emit('message.updated', { info: info('b') });
    emit('message.part.updated', { part: part(finalText, 'p2', 'b') });
    finished = true;
    emit('message.updated', { info: info('b', true) });
  } else if (mode === 'reconnect') {
    emit('message.part.updated', { part: part('前半段') });
    await pause(30);
    eventResponse.end();
  } else if (mode === 'cancel') {
    emit('message.part.updated', { part: part('取消前') });
  } else if (mode === 'isolation') {
    emit('message.part.updated', { part: part('不应显示的思考', 'reason', 'a', 'reasoning') });
    emit('message.updated', { info: { ...info('old'), parentID: 'old-user' } });
    emit('message.part.updated', { part: part('旧回合泄漏', 'old-p', 'old') });
    emit('message.part.updated', { part: { ...part('其他会话泄漏', 'other-p'), sessionID: 'other' } });
    emit('message.part.updated', { part: part('稍后替换') });
    emit('message.part.removed', { sessionID: 's', messageID: 'a', partID: 'p' });
    emit('message.part.updated', { part: part(finalText, 'final-p') });
    finished = true;
    emit('message.updated', { info: info('a', true) });
  }
}
const server = http.createServer(async (req, res) => {
  if (req.url === '/event') {
    subscriptions++;
    eventResponse = res;
    res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': connected\n\n');
    if (mode === 'reconnect' && subscriptions > 1) {
      finished = true;
      setTimeout(() => { emit('message.updated', { info: info() }); emit('message.part.updated', { part: part(finalText) }); emit('message.updated', { info: info('a', true) }); }, 20);
    }
    return;
  }
  if (req.url === '/session/s/prompt_async') {
    posts++;
    let raw = ''; for await (const chunk of req) raw += chunk;
    userId = JSON.parse(raw).messageID;
    res.writeHead(204); res.end();
    const task = produce().finally(() => tasks.delete(task)); tasks.add(task);
    return;
  }
  if (req.url === '/session/s/message') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(snapshot())); return; }
  if (req.url === '/session/s/status') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ type: finished ? 'idle' : 'busy' })); return; }
  if (req.url === '/session/status') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ s: { type: finished ? 'idle' : 'busy' } })); return; }
  if (req.url === '/session/s/abort') { aborted++; res.writeHead(200); res.end('true'); return; }
  res.writeHead(404); res.end();
});
server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
function prepare(nextMode, text) { mode = nextMode; userId = ''; finished = false; subscriptions = 0; posts = 0; aborted = 0; finalText = text; }
const execute = (onEvent = () => {}, options = {}) => streamOpencodeChat({ base, sessionId: 's', text: '测试', onEvent, idleTimeoutMs: 1500, maxDurationMs: 8000, reconnectTimeoutMs: 150, ...options });

try {
  prepare('before-part', '先到齐');
  const early = [];
  const first = await execute((type, value) => { if (type === 'delta') early.push(value.text); });
  assert.ok(early.some(text => text === '先'), `missing buffered delta: ${JSON.stringify(early)}`);
  assert.ok(early.some(text => text === '先到'));
  assert.equal(first.reply, '先到齐');
  console.log('PASS delta-before-part is buffered and streamed before final authoritative reconciliation');

  prepare('final', '尾巴完整');
  const tails = [];
  assert.equal((await execute((type, value) => { if (type === 'delta') tails.push(value.text); })).reply, '尾巴完整');
  assert.equal(tails.at(-1), '尾巴完整');
  console.log('PASS terminal message event cannot truncate a missing final text snapshot');

  prepare('tools', '整理完成');
  const events = [];
  const third = await execute((type, value) => events.push({ type, value }), { idleTimeoutMs: 100 });
  assert.ok(third.reply.includes('整理完成'));
  assert.ok(events.some(event => event.type === 'activity' && event.value.name === 'read'));
  assert.ok(!JSON.stringify(events).includes('DO_NOT_RENDER_'));
  assert.equal(posts, 1);
  console.log('PASS multi-assistant tool round survives text silence and exposes bounded tool metadata only');

  prepare('reconnect', '前半段和后半段');
  const fourth = await execute();
  assert.equal(fourth.reply, finalText);
  assert.ok(subscriptions > 1);
  assert.equal(posts, 1);
  assert.equal(aborted, 0);
  console.log('PASS upstream event reconnect keeps one original prompt and recovers authoritative final text');

  prepare('cancel', '取消后不应覆盖');
  const controller = new AbortController();
  const cancelledText = [];
  await assert.rejects(execute((type, value) => { if (type === 'delta') { cancelledText.push(value.text); controller.abort(); } }, { signal: controller.signal }), { name: 'AbortError' });
  assert.ok(!cancelledText.includes(finalText));
  assert.equal(aborted, 1);
  console.log('PASS cancellation freezes received text and aborts upstream once without final snapshot overwrite');

  prepare('isolation', '只有当前正文');
  const isolated = [];
  const sixth = await execute((type, value) => { if (type === 'delta') isolated.push(value.text); });
  assert.equal(sixth.reply, finalText);
  assert.ok(!isolated.some(value => /思考|泄漏/.test(value)));
  assert.equal(posts, 1);
  console.log('PASS reasoning, other sessions and old turns stay private; removed parts stay removed');
  console.log('ALL PASS (6 adversarial stream groups)');
} finally {
  await Promise.allSettled([...tasks]);
  for (const socket of sockets) socket.destroy();
  await new Promise(resolve => server.close(resolve));
}
