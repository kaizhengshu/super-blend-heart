import assert from 'node:assert/strict';
import { createRongrongChatHub } from '../../bh-agent/personal/chat-hub.mjs';

const flush = () => new Promise(resolve => setImmediate(resolve));
const controls = new Map();
let modelRuns = 0, cancelCalls = [], rejectCancel = false, instant = 1000;
const directory = 'isolated-hub-test';
const hub = createRongrongChatHub({
  now: () => instant,
  retentionMs: 100,
  run: (_root, message, options) => {
    modelRuns++;
    return new Promise((resolve, reject) => controls.set(options.requestId, { message, ...options, resolve, reject }));
  },
  cancel: async (_root, requestId) => {
    cancelCalls.push(requestId);
    if (rejectCancel) throw new Error('测试：上游尚未确认取消');
    const current = controls.get(requestId);
    current?.resolve({ reply: hub.get(directory, requestId)?.reply || '', status: 'cancelled' });
    return { ok: true, cancelled: true };
  },
});
const row = id => hub.get(directory, id);
async function running(id, message = id) {
  const result = hub.start(directory, { requestId: id, message });
  for (let i = 0; i < 20 && !controls.has(id); i++) await flush();
  assert.ok(controls.has(id), `run was not started for ${id}`);
  return result;
}
async function finish(id, fields = {}) { controls.get(id).resolve({ reply: row(id).reply, status: 'done', ...fields }); await flush(); }
function collect(target) {
  return (type, data) => target.push(typeof type === 'object' ? type : { type, data });
}
function snapshots(events) { return events.map(event => event.data || event).filter(Boolean); }
function statusOf(snapshot) { return snapshot.status || snapshot.turn?.status; }

await running('a', '原始消息');
assert.equal(hub.start(directory, { requestId: 'a', message: '原始消息' }).requestId, 'a');
assert.equal(modelRuns, 1);
assert.throws(() => hub.start(directory, { requestId: 'a', message: '偷偷替换消息' }), error => error.status === 409);
assert.throws(() => hub.start(directory, { requestId: 'b', message: '同时发送' }), error => error.status === 409);
assert.equal(hub.snapshot(directory).busy, true);
console.log('PASS request IDs are idempotent, content bound, and a root admits one active turn');

const firstSubscriber = [];
const unsubscribe = hub.subscribe(directory, 'a', collect(firstSubscriber));
const first = controls.get('a');
first.onEvent('ready', { sessionId: 'session-a' });
first.onEvent('status', { phase: 'working', text: '正在整理资料' });
first.onEvent('activity', { id: 'tool-a', name: 'read', status: 'running' });
first.onEvent('delta', { text: '前半段' });
const initialSeq = row('a').seq;
assert.equal(row('a').reply, '前半段');
assert.equal(row('a').sessionId, 'session-a');
assert.ok(row('a').activities.some(activity => activity.id === 'tool-a'));
unsubscribe();
first.onEvent('delta', { text: '前半段和后半段' });
assert.equal(first.signal.aborted, false, 'leaving a subscriber must not stop the model');
assert.equal(cancelCalls.length, 0);
assert.ok(row('a').seq > initialSeq);
const reconnect = [];
const detach = hub.subscribe(directory, 'a', collect(reconnect));
assert.ok(snapshots(reconnect).some(snapshot => snapshot.reply === '前半段和后半段' || snapshot.text === '前半段和后半段' || snapshot.turn?.reply === '前半段和后半段'), 'late subscriber did not receive the canonical partial response');
await finish('a');
assert.equal(row('a').status, 'done');
assert.equal(hub.snapshot(directory).busy, false);
detach();
const terminalReplay = [];
hub.subscribe(directory, 'a', collect(terminalReplay))();
assert.ok(snapshots(terminalReplay).some(snapshot => statusOf(snapshot) === 'done'));
assert.equal(hub.start(directory, { requestId: 'a', message: '原始消息' }).status, 'done');
assert.equal(modelRuns, 1);
console.log('PASS reconnect replays canonical text and terminal state without regenerating or cancelling');

await running('error');
controls.get('error').onEvent('delta', { text: '发生错误前已经收到的正文' });
controls.get('error').reject(new Error('测试上游断流'));
await flush();
assert.equal(row('error').status, 'error');
assert.equal(row('error').reply, '发生错误前已经收到的正文');
assert.ok(String(row('error').error).includes('测试上游断流'));
console.log('PASS a failed generation preserves its partial body and a reviewable terminal error');

await running('next');
const beforeOldCancel = cancelCalls.length;
await hub.cancel(directory, 'a');
assert.equal(cancelCalls.length, beforeOldCancel);
assert.equal(row('next').status, 'running');
assert.equal(controls.get('next').signal.aborted, false);
rejectCancel = true;
await assert.rejects(hub.cancel(directory, 'next'), /尚未确认/);
assert.equal(row('next').status, 'running');
assert.equal(controls.get('next').signal.aborted, false, 'an unconfirmed stop must retain the running model owner');
assert.throws(() => hub.start(directory, { requestId: 'too-early', message: '停止尚未确认' }), error => error.status === 409);
rejectCancel = false;
controls.get('next').onEvent('delta', { text: '保留这半段' });
await hub.cancel(directory, 'next');
await flush();
assert.equal(row('next').status, 'cancelled');
assert.equal(row('next').reply, '保留这半段');
console.log('PASS delayed old cancellation is harmless; failed cancellation never pretends generation stopped');

await running('unconfirmed');
controls.get('unconfirmed').onEvent('delta', { text: '上游停止确认前保留的正文' });
controls.get('unconfirmed').reject(Object.assign(new Error('OpenCode 尚未确认停止'), { code: 'cancel_unconfirmed' }));
await flush();
assert.equal(row('unconfirmed').status, 'running');
assert.equal(row('unconfirmed').phase, 'cancelling');
assert.equal(hub.snapshot(directory).busy, true);
assert.throws(() => hub.start(directory, { requestId: 'before-confirmation', message: '不能提前发下一条' }), error => error.status === 409);
await hub.cancel(directory, 'unconfirmed');
assert.equal(row('unconfirmed').status, 'cancelled');
assert.equal(row('unconfirmed').reply, '上游停止确认前保留的正文');
assert.equal(hub.snapshot(directory).busy, false);
console.log('PASS uncertain upstream cancellation retains ownership until a later confirmed stop');

await running('survives-ttl');
instant += 1000;
assert.equal(row('a'), null);
assert.equal(row('error'), null);
assert.equal(row('survives-ttl').status, 'running');
await finish('survives-ttl', { reply: '长期回合的结果' });
assert.equal(row('survives-ttl').reply, '长期回合的结果');
instant += 101;
assert.equal(row('survives-ttl'), null);
console.log('PASS retention expires terminal replay while keeping an active generation recoverable');

console.log('ALL PASS (6 resumable chat hub groups)');
