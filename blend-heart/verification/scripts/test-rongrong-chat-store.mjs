import assert from 'node:assert/strict';
import { useSharedRongrongChat } from '../../bh-web/src/features/personal/chatStore.js';

const chat = useSharedRongrongChat();
const nativeFetch = globalThis.fetch;
const encoder = new TextEncoder();
let mode = 'reconnect', activeId, activeMessage, resultText = '', serverBusy = false, streamController, stoppedSubscription = false;
let posts = 0, resumes = 0;
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
const event = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ requestId: activeId, ...data })}\n\n`;
const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
function response(frames, close = true) {
  return new Response(new ReadableStream({
    start(controller) { streamController = controller; controller.enqueue(encoder.encode(frames)); if (close) controller.close(); },
    cancel() { stoppedSubscription = true; },
  }), { headers: { 'Content-Type': 'text/event-stream' } });
}
function history() {
  return activeId ? [
    { id: `u-${activeId}`, role: 'user', requestId: activeId, text: activeMessage, time: Date.now() },
    { id: `a-${activeId}`, role: 'rongrong', requestId: activeId, text: resultText, status: serverBusy ? 'streaming' : 'done', time: Date.now() },
  ] : [];
}
globalThis.fetch = async (url, options = {}) => {
  const method = options.method || 'GET';
  if (String(url).includes('/stream')) {
    if (method === 'POST') {
      posts++;
      const body = JSON.parse(options.body);
      activeId = body.requestId; activeMessage = body.message; serverBusy = true; resultText = '已经收到';
      if (mode === 'reconnect') return response(event('delta', { text: resultText }));
      if (mode === 'bad-protocol') return response(event('delta', { text: resultText }) + 'event: delta\ndata: {bad}\n\n');
      return response(event('start', {}) + event('delta', { text: resultText }), false);
    }
    resumes++;
    assert.ok(String(url).includes(`requestId=${activeId}`));
    serverBusy = false; resultText = '已经收到并继续完成';
    return response(event('delta', { text: resultText }) + event('done', { reply: resultText, status: 'done' }));
  }
  if (String(url).endsWith('/cancel')) return json({ message: '测试：服务未确认停止' }, 503);
  if (method === 'DELETE') { activeId = null; resultText = ''; return json({ ok: true }); }
  return json({ busy: serverBusy, requestId: activeId, message: activeMessage, reply: resultText, phase: 'answering', startedAt: Date.now(), messages: history(), activities: [] });
};

try {
  await chat.send('网络断开时也只发送一次');
  assert.equal(posts, 1);
  assert.equal(resumes, 1);
  assert.equal(chat.thinking.value, false);
  assert.equal(chat.log.value.filter(row => row.role === 'user').length, 1);
  assert.equal(chat.log.value.filter(row => row.role !== 'user').length, 1);
  assert.equal(chat.log.value.at(-1).text, '已经收到并继续完成');
  console.log('PASS browser store reconnects one original turn without reposting or duplicating bubbles');

  await chat.clear();
  mode = 'cancel-failure'; stoppedSubscription = false;
  const pending = chat.send('取消失败应继续持有本轮');
  for (let i = 0; i < 100 && chat.log.value.at(-1)?.text !== '已经收到'; i++) await tick();
  assert.equal(chat.log.value.at(-1)?.text, '已经收到');
  assert.equal(await chat.cancel(), false);
  assert.equal(chat.thinking.value, true);
  assert.equal(chat.cancelling.value, false);
  assert.equal(stoppedSubscription, false);
  assert.ok(chat.syncError.value.includes('停止尚未确认'));
  serverBusy = false; resultText = '服务继续生成后真正完成';
  streamController.enqueue(encoder.encode(event('done', { reply: resultText, status: 'done' })));
  await pending;
  assert.equal(chat.log.value.at(-1).status, 'done');
  assert.equal(chat.log.value.at(-1).text, resultText);
  console.log('PASS a failed stop request keeps the turn busy and subscribed until a real terminal result');

  await chat.clear();
  posts = 0; resumes = 0;
  activeId = 'another-tab-active'; activeMessage = '另一个页面已经开始的问题'; serverBusy = true; resultText = '另一页面的半段正文';
  await chat.hydrate();
  for (let i = 0; i < 100 && chat.thinking.value; i++) await tick();
  assert.equal(posts, 0);
  assert.equal(resumes, 1);
  assert.equal(chat.log.value.filter(row => row.role === 'user').length, 1);
  assert.equal(chat.log.value.filter(row => row.role !== 'user').length, 1);
  assert.equal(chat.log.value.at(-1).text, '已经收到并继续完成');
  assert.equal(chat.thinking.value, false);
  console.log('PASS hydration adopts a running turn from another viewer without starting a new prompt');

  await chat.clear();
  mode = 'bad-protocol'; posts = 0; resumes = 0;
  await chat.send('协议错误后不要无限重新连接');
  assert.equal(chat.thinking.value, true, 'the server still owns an active generation');
  assert.equal(chat.connection.value, 'offline');
  assert.equal(chat.log.value.at(-1).text, '已经收到');
  assert.equal(posts, 1);
  assert.equal(resumes, 0);
  for (let i = 0; i < 10; i++) await tick();
  assert.equal(resumes, 0, 'nonretryable protocol errors must not start an automatic retry loop');
  mode = 'manual-reconnect';
  await chat.hydrate();
  for (let i = 0; i < 100 && chat.thinking.value; i++) await tick();
  assert.equal(posts, 1);
  assert.equal(resumes, 1);
  assert.equal(chat.thinking.value, false);
  assert.equal(chat.log.value.at(-1).text, '已经收到并继续完成');
  console.log('PASS nonretryable protocol failure pauses automatic recovery while manual resume keeps the original turn');
  console.log('ALL PASS (4 shared browser store groups)');
} finally {
  globalThis.fetch = nativeFetch;
}
