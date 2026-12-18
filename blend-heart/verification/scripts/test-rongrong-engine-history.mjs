import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { readRongrongChat } from '../../.opencode/lib/bh-agent-lib.js';
import { normalizeChatMessageTimes, mergeChatRows } from '../../bh-agent/personal/chat-history.mjs';
import { sessionMessagesToChatLog } from '../../tools/bh-batch-runner/opencode-message-lib.mjs';

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-engine-history-'));
const sockets = new Set();
const baseTime = Date.now();
const row = (id, role, text, created, parentID) => ({ info: { id, role, sessionID: 's', ...(parentID ? { parentID } : {}), time: { created, ...(role === 'assistant' ? { completed: baseTime + 10000 } : {}) } }, parts: [{ id: `part-${id}`, type: 'text', text }] });
let raw = [
  // Parent identity must recover order even if an API returns a zero-time assistant first.
  row('a-old', 'assistant', '旧回答', 0, 'u-old'),
  row('u-old', 'user', '旧问题', baseTime + 1000),
  row('u-current', 'user', '延迟落库的问题', baseTime + 5000),
  row('a-current', 'assistant', '八段完整回复', baseTime + 5200, 'u-current'),
];
const server = http.createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (req.url === '/global/health') { res.end('{}'); return; }
  if (req.url === '/session/s' || req.url === '/api/session/s') { res.end('{"id":"s"}'); return; }
  if (req.url === '/session/s/message' || req.url === '/api/session/s/message') { res.end(JSON.stringify(raw)); return; }
  res.writeHead(404); res.end('{}');
});
server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
const previousStub = process.env.BH_BATCH_STUB;
try {
  process.env.BH_BATCH_STUB = '1';
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  fs.mkdirSync(path.join(fixture, 'control/batch'), { recursive: true });
  fs.mkdirSync(path.join(fixture, 'control/agents'), { recursive: true });
  fs.writeFileSync(path.join(fixture, 'control/batch/runner.yaml'), `opencode:\n  url: http://127.0.0.1:${server.address().port}\n`);
  const stateFile = path.join(fixture, 'control/agents/rongrong-session.json');
  const saved = { sessionId: 's', chatTurn: { requestId: 'delayed-turn', sessionId: 's', userText: '延迟落库的问题', reply: '八段完整回复', status: 'done', startedAt: baseTime + 4000 }, localChats: [
    { id: 'local-user-memory', role: 'user', text: '记住：偏好', time: baseTime + 3000 },
    { id: 'local-reply-memory', role: 'rongrong', text: '记住了。', time: baseTime + 3001 },
  ] };
  fs.writeFileSync(stateFile, JSON.stringify(saved));
  const expected = ['旧问题', '旧回答', '记住：偏好', '记住了。', '延迟落库的问题', '八段完整回复'];
  for (let refresh = 0; refresh < 2; refresh++) {
    const snapshot = await readRongrongChat(fixture);
    assert.deepEqual(snapshot.messages.map(x => x.text), expected);
    const user = snapshot.messages.find(x => x.requestId === 'delayed-turn' && x.role === 'user');
    const answer = snapshot.messages.find(x => x.requestId === 'delayed-turn' && x.role === 'rongrong');
    assert.equal(user.time, baseTime + 5000); assert.equal(answer.time, user.time + 1);
  }
  console.log('PASS delayed OpenCode user persistence cannot move a completed answer before its question on refresh');
  delete saved.chatTurn;
  raw = [raw[0], raw[1], raw[2], row('a-current', 'assistant', '八段完整回复', 0, 'u-current')];
  fs.writeFileSync(stateFile, JSON.stringify(saved));
  assert.deepEqual((await readRongrongChat(fixture)).messages.map(x => x.text), expected);
  console.log('PASS parent identity orders zero-time raw assistant messages while local command pairs remain between turns');
  const legacy = [row('u', 'user', '老格式问题', 100), row('a', 'assistant', '老格式回答', 0)];
  const legacyRows = sessionMessagesToChatLog(normalizeChatMessageTimes(legacy));
  assert.deepEqual(legacyRows.map(x => x.text), ['老格式问题', '老格式回答']);
  assert.equal(legacyRows[1].time, 101);
  const merged = mergeChatRows([{ role: 'user', text: '问题', time: 100 }, { role: 'rongrong', text: '回答', time: 0 }], [{ role: 'user', text: '本地问题', time: 200 }, { role: 'rongrong', text: '本地回答', time: 201 }]);
  assert.deepEqual(merged.map(x => x.text), ['问题', '回答', '本地问题', '本地回答']);
  assert.equal(legacy[1].info.time.created, 0, 'display normalization does not modify persisted upstream facts');
  console.log('PASS legacy records lacking both parent and time retain source sequence without mutating upstream data');
} finally {
  if (previousStub === undefined) delete process.env.BH_BATCH_STUB; else process.env.BH_BATCH_STUB = previousStub;
  for (const socket of sockets) socket.destroy();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(fixture, { recursive: true, force: true });
}
