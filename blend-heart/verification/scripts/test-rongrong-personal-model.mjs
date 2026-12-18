import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { runPersonalModel } from '../../bh-agent/personal/model.mjs';
import { addMemory, readPersonalState } from '../../bh-agent/personal/store.mjs';

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-personal-model-'));
const sockets = new Set();
let mode = 'normal', eventResponse, permission, userId, prompts = 0, sessions = 0;
const sessionId = 'personal-background';
const info = () => ({ id: 'assistant', role: 'assistant', sessionID: sessionId, parentID: userId, finish: 'stop', time: { created: 1, completed: 2 } });
const parts = () => [{ id: 'text', type: 'text', messageID: 'assistant', sessionID: sessionId, text: '基于实际上下文完成的结果。' }];
const server = http.createServer(async (req, res) => {
  if (req.url === '/global/health') { res.setHeader('Content-Type', 'application/json'); res.end('{"healthy":true}'); return; }
  if (req.url === '/session' && req.method === 'POST') {
    let body = ''; for await (const chunk of req) body += chunk;
    const request = JSON.parse(body); sessions++; permission = request.permission;
    assert.ok(request.title.includes('融融'));
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ id: sessionId, ...(mode === 'no-permission' ? {} : { permission }) })); return;
  }
  if (req.url === '/event') { eventResponse = res; res.writeHead(200, { 'Content-Type': 'text/event-stream' }); res.write(': connected\n\n'); return; }
  if (req.url === `/session/${sessionId}/prompt_async`) {
    let body = ''; for await (const chunk of req) body += chunk;
    const request = JSON.parse(body); userId = request.messageID; prompts++;
    assert.equal(request.agent, 'bh-rongrong'); assert.ok(request.system.includes('喜欢简洁的说明')); assert.ok(request.system.includes('不可修改文件'));
    assert.ok(request.parts[0].text.includes('测试委托'));
    eventResponse.write(`data: ${JSON.stringify({ type: 'message.updated', properties: { info: info() } })}\n\n`);
    eventResponse.write(`data: ${JSON.stringify({ type: 'message.part.updated', properties: { part: parts()[0] } })}\n\n`);
    res.writeHead(204); res.end(); return;
  }
  if (req.url === `/session/${sessionId}/message`) { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify([{ info: info(), parts: parts() }])); return; }
  res.writeHead(404); res.end();
});
server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
const previousStub = process.env.BH_BATCH_STUB;
try {
  delete process.env.BH_BATCH_STUB;
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  fs.mkdirSync(path.join(fixture, 'control/batch'), { recursive: true });
  fs.writeFileSync(path.join(fixture, 'control/batch/opencode-link.json'), JSON.stringify({ enabled: true, lastPort: server.address().port }));
  addMemory(fixture, { text: '喜欢简洁的说明' });
  const humanFile = path.join(fixture, 'control/agents/rongrong-session.json');
  fs.writeFileSync(humanFile, '{"sessionId":"human-chat"}');
  const work = { kind: 'research', title: '测试委托', instruction: '整理已给资料' };
  let backgroundSession;
  const result = await runPersonalModel(fixture, readPersonalState(fixture), work, { onSession: value => { backgroundSession = value; } });
  assert.equal(result.body, '基于实际上下文完成的结果。'); assert.equal(backgroundSession.sessionId, sessionId);
  assert.deepEqual(permission[0], { permission: '*', pattern: '*', action: 'deny' });
  assert.deepEqual(permission.slice(1).map(x => x.permission), ['read', 'glob', 'grep', 'webfetch', 'websearch']);
  assert.equal(fs.readFileSync(humanFile, 'utf8'), '{"sessionId":"human-chat"}');
  assert.equal(sessions, 1); assert.equal(prompts, 1);
  console.log('PASS personal model uses an independent read-only session and the real streamed result');
  mode = 'no-permission';
  await assert.rejects(runPersonalModel(fixture, readPersonalState(fixture), work), /未确认.*只读权限/);
  assert.equal(prompts, 1);
  console.log('PASS a server that ignores read-only permission configuration never receives a background prompt');
  process.env.BH_BATCH_STUB = '1';
  await assert.rejects(runPersonalModel(fixture, readPersonalState(fixture), work), /模拟模式/);
  assert.equal(sessions, 2); assert.equal(prompts, 1);
  console.log('PASS simulation mode reports blocked without inventing model output or consuming a model call');
} finally {
  if (previousStub === undefined) delete process.env.BH_BATCH_STUB; else process.env.BH_BATCH_STUB = previousStub;
  for (const socket of sockets) socket.destroy();
  await new Promise(resolve => server.close(resolve));
  fs.rmSync(fixture, { recursive: true, force: true });
}
