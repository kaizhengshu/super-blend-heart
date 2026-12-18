import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parsePersonalIntent, handlePersonalIntent } from '../../bh-agent/personal/chat-intents.mjs';
import { composePersonalContext } from '../../bh-agent/personal/context.mjs';
import { readPersonalState, addMemory, deletePersonalItem } from '../../bh-agent/personal/store.mjs';
import { streamRongrongChat, readRongrongChat, clearRongrongChat } from '../../.opencode/lib/bh-agent-lib.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rongrong-chat-'));
const now = Date.parse('2026-12-15T15:50:00Z'); // Shanghai 23:50, tests cross midnight.
try {
  assert.equal(parsePersonalIntent('你好呀'), null);
  assert.equal(parsePersonalIntent('你能记住什么？'), null);
  assert.equal(parsePersonalIntent('明天有什么安排？'), null);
  assert.equal(parsePersonalIntent('10分钟后提醒我喝水', now).dueAt, '2026-12-15T16:00:00.000Z');
  assert.equal(parsePersonalIntent('明天早上9点提醒我交材料', now).dueAt, '2026-12-16T01:00:00.000Z');
  assert.equal(parsePersonalIntent('提醒我明天下午3点开会', now).dueAt, '2026-12-16T07:00:00.000Z');
  assert.equal(parsePersonalIntent('后天晚上8点半提醒我散步', now).dueAt, '2026-12-17T12:30:00.000Z');
  for (const text of ['今天9点提醒我开会', '明天25点提醒我交材料', '明天9点99分提醒我交材料', '提醒我过会儿吃饭']) {
    assert.equal(parsePersonalIntent(text, now).type, 'clarify');
  }
  assert.equal(handlePersonalIntent(root, '记住：我喜欢简短的回复').reply.includes('记住了'), true);
  assert.equal(readPersonalState(root).memories.length, 1);
  handlePersonalIntent(root, '记住：我喜欢简短的回复');
  assert.equal(readPersonalState(root).memories.length, 1, 'explicit identical memories dedupe');
  handlePersonalIntent(root, '明天早上9点提醒我交材料', now);
  assert.equal(readPersonalState(root).commitments[0].dueAt, '2026-12-16T01:00:00.000Z');
  handlePersonalIntent(root, '委托：整理下周学习计划', now);
  assert.equal(readPersonalState(root).commitments[0].kind, 'research');
  for (let i = 0; i < 41; i++) addMemory(root, { text: `记忆${i}` });
  const fresh = composePersonalContext(root);
  assert.ok(fresh.includes('记忆40') && !fresh.includes('我喜欢简短的回复'), 'context uses recent bounded memories');
  const newest = readPersonalState(root).memories[0];
  deletePersonalItem(root, 'memories', newest.id);
  assert.ok(!composePersonalContext(root).includes('记忆40'), 'deletions reflected on the next turn');
  console.log('PASS explicit intent parsing, Shanghai dates, ambiguity, persistence, dedupe, current memory context');

  const events = [];
  const out = await streamRongrongChat(root, '记住：不要在晚上打扰我', {
    requestId: 'local-command', signal: new AbortController().signal, onEvent: (...event) => events.push(event),
  });
  assert.equal(out.status, 'done');
  assert.equal(events[0][0], 'delta');
  const history = await readRongrongChat(root);
  assert.equal(history.messages.length, 2, 'local command works with no OpenCode service/session');
  assert.match(history.messages[1].text, /记住了/);
  assert.equal(readPersonalState(root).settings.quietStart, '23:00', 'remembered preference does not silently modify settings');
  clearRongrongChat(root);
  assert.equal((await readRongrongChat(root)).messages.length, 0);
  assert.ok(readPersonalState(root).memories.length > 0, 'clearing chat is separate from personal memory');
  console.log('PASS model-independent command stream, persistent history, chat/memory lifecycle separation');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
