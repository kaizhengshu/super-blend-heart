import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addCommitment, addMemory, appendInbox, deletePersonalItem, patchSettings, personalDir, readPersonalState, resetPersonalData, updatePersonalState } from '../../bh-agent/personal/store.mjs';
import { personalPolicy } from '../../bh-agent/personal/policy.mjs';
import { personalTick } from '../../bh-agent/personal/runtime.mjs';

// All fixtures are isolated. These tests neither call a live model nor touch the user's personal desk.
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-personal-'));
const date = value => new Date(value);
let checks = 0;
function root(name) { const directory = path.join(fixture, name); fs.mkdirSync(directory); return directory; }
function pass(name) { checks++; console.log(`PASS ${name}`); }
const research = (directory, values = {}) => addCommitment(directory, { title: '整理测试资料', kind: 'research', instruction: '只整理给定信息', dueAt: '2026-12-15T18:00:00+08:00', ...values });
const success = async () => ({ body: '实际模型结果的测试替身', sessionId: 'isolated-test-session' });

try {
  {
    const directory = root('window');
    const settings = readPersonalState(directory).settings;
    for (const [time, expected] of [['17:59', false], ['18:00', true], ['23:59', true], ['00:00', true], ['08:59', true], ['09:00', false]]) {
      assert.equal(personalPolicy(settings, date(`2026-12-15T${time}:00+08:00`)).inNightWindow, expected, time);
    }
    pass('18:00–09:00 boundaries use Shanghai wall clock across midnight');
  }
  {
    const directory = root('quiet-reminder');
    patchSettings(directory, { proactive: false });
    addCommitment(directory, { title: '喝水', dueAt: '2026-12-15T23:10:00+08:00', repeat: 'none' });
    await personalTick(directory, { now: date('2026-12-15T23:11:00+08:00'), model: success });
    assert.equal(readPersonalState(directory).inbox.length, 0);
    await personalTick(directory, { now: date('2026-12-16T07:00:00+08:00'), model: success });
    await personalTick(directory, { now: date('2026-12-16T07:01:00+08:00'), model: success });
    const state = readPersonalState(directory);
    assert.equal(state.inbox.length, 1);
    assert.equal(state.inbox[0].title, '喝水');
    assert.equal(state.commitments[0].status, 'done');
    pass('quiet reminders wait, then deliver once despite repeated ticks');
  }
  {
    const directory = root('day-reminder');
    patchSettings(directory, { proactive: false });
    addCommitment(directory, { title: '下午的提醒', dueAt: '2026-12-15T14:00:00+08:00', repeat: 'daily' });
    let calls = 0;
    const model = async () => { calls++; return success(); };
    await personalTick(directory, { now: date('2026-12-17T15:00:00+08:00'), model });
    const state = readPersonalState(directory);
    assert.equal(calls, 0);
    assert.equal(state.inbox.length, 1);
    assert.equal(state.commitments[0].dueAt, '2026-12-18T06:00:00.000Z');
    pass('daytime reminders work without model; missed repeats coalesce instead of flooding');
  }
  {
    const directory = root('research');
    patchSettings(directory, { proactive: false });
    research(directory);
    let calls = 0, release, started;
    const entered = new Promise(resolve => { started = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    const model = async () => { calls++; started(); await gate; return success(); };
    await personalTick(directory, { now: date('2026-12-15T17:59:00+08:00'), model });
    assert.equal(calls, 0);
    const first = personalTick(directory, { now: date('2026-12-15T18:00:00+08:00'), model });
    await entered;
    assert.equal((await personalTick(directory, { model })).busy, true);
    release(); await first;
    await personalTick(directory, { now: date('2026-12-15T18:01:00+08:00'), model });
    const state = readPersonalState(directory);
    assert.equal(calls, 1);
    assert.equal(state.inbox[0].body, '实际模型结果的测试替身');
    assert.equal(state.commitments[0].status, 'done');
    pass('research waits for window; concurrent ticks cannot duplicate one work item');
  }
  {
    const directory = root('backoff-budget');
    patchSettings(directory, { proactive: false, maxModelRunsPerDay: 2 });
    research(directory);
    let calls = 0;
    const failing = async () => { calls++; throw new Error('测试连接不可用'); };
    assert.equal((await personalTick(directory, { now: date('2026-12-15T20:00:00+08:00'), model: failing })).blocked, true);
    assert.equal((await personalTick(directory, { now: date('2026-12-15T20:01:00+08:00'), model: failing })).backingOff, true);
    await personalTick(directory, { now: date('2026-12-15T20:03:00+08:00'), model: failing });
    assert.equal((await personalTick(directory, { now: date('2026-12-15T20:08:00+08:00'), model: failing })).budgetReached, true);
    assert.equal(calls, 2);
    assert.equal(readPersonalState(directory).inbox.length, 0);
    await personalTick(directory, { now: date('2026-12-16T00:01:00+08:00'), model: success });
    assert.equal(readPersonalState(directory).commitments[0].status, 'done');
    pass('failed work backs off, consumes bounded attempts, and resumes on a new Shanghai day');
  }
  {
    const directory = root('brief-idempotent');
    addMemory(directory, { text: '周末想多散步', category: 'goal' });
    let calls = 0;
    const model = async () => { calls++; return success(); };
    await personalTick(directory, { now: date('2026-12-15T08:30:00+08:00'), model });
    await personalTick(directory, { now: date('2026-12-15T08:31:00+08:00'), model });
    assert.equal(calls, 1);
    assert.equal(readPersonalState(directory).inbox[0].kind, 'morning');
    pass('morning brief is based on real stored context and has one durable daily result');
  }
  {
    const directory = root('restart');
    patchSettings(directory, { proactive: false });
    research(directory);
    updatePersonalState(directory, state => {
      state.runtime = { ...state.runtime, status: 'running', activeId: state.commitments[0].id, activeBase: 'http://127.0.0.1:1', lastSessionId: 'interrupted' };
      Object.assign(state.commitments[0], { runToken: 'old-token', attempts: 1 });
    });
    let calls = 0;
    const model = async () => { calls++; return success(); };
    const first = await personalTick(directory, { now: date('2026-12-15T20:00:00+08:00'), model, abortSession: async () => false });
    assert.equal(first.recoveryPending, true);
    assert.equal(calls, 0);
    await personalTick(directory, { now: date('2026-12-15T20:03:00+08:00'), model, abortSession: async () => true });
    assert.equal(calls, 0);
    await personalTick(directory, { now: date('2026-12-15T20:06:00+08:00'), model, abortSession: async () => true });
    assert.equal(calls, 1);
    assert.equal(readPersonalState(directory).inbox.length, 1);
    pass('restart recovery requires confirmed upstream stop before retrying interrupted work');
  }
  {
    const directory = root('erase-in-flight');
    patchSettings(directory, { proactive: false });
    research(directory);
    let release, started;
    const gate = new Promise(resolve => { release = resolve; });
    const entered = new Promise(resolve => { started = resolve; });
    const task = personalTick(directory, { now: date('2026-12-15T20:00:00+08:00'), model: async () => { started(); await gate; return { body: '不应重新出现的私人信息' }; } });
    await entered;
    resetPersonalData(directory);
    release(); await task;
    const state = readPersonalState(directory);
    assert.equal(state.settings.enabled, false);
    assert.equal(state.inbox.length, 0);
    assert.equal(state.commitments.length, 0);
    assert.ok(!fs.readFileSync(path.join(personalDir(directory), 'state.json'), 'utf8').includes('不应重新出现'));
    pass('clearing data invalidates in-flight work even if a model ignores cancellation');
  }
  {
    const directory = root('delete-in-flight');
    patchSettings(directory, { proactive: false });
    const item = research(directory);
    let release, started;
    const gate = new Promise(resolve => { release = resolve; });
    const entered = new Promise(resolve => { started = resolve; });
    const task = personalTick(directory, { now: date('2026-12-15T20:00:00+08:00'), model: async () => { started(); await gate; return success(); } });
    await entered;
    deletePersonalItem(directory, 'commitments', item.id);
    release(); await task;
    assert.equal(readPersonalState(directory).inbox.length, 0);
    pass('removing a delegated item while running suppresses its late result');
  }
  {
    const directory = root('byte-budget');
    addMemory(directory, { text: '原本有效的数据' });
    const file = path.join(personalDir(directory), 'state.json');
    const before = fs.readFileSync(file, 'utf8');
    assert.throws(() => updatePersonalState(directory, state => { state.profile.bio = '中'.repeat(3 * 1024 * 1024); }), /存储上限/);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    updatePersonalState(directory, state => {
      for (let i = 0; i < 180; i++) appendInbox(state, { title: `结果${i}`, body: '中'.repeat(24000) });
    });
    const state = readPersonalState(directory);
    assert.ok(fs.statSync(file).size < 8 * 1024 * 1024);
    assert.equal(state.inbox[0].title, '结果179');
    assert.ok(state.inbox.length < 180);
    pass('UTF-8 byte limits reject oversized changes atomically and retain newest bounded reports');
  }
  {
    const directory = root('corruption');
    addMemory(directory, { text: '真实资料' });
    const file = path.join(personalDir(directory), 'state.json');
    fs.writeFileSync(file, '{truncated');
    assert.throws(() => readPersonalState(directory), /保留原文件/);
    assert.throws(() => addMemory(directory, { text: '不应覆盖' }), /保留原文件/);
    assert.equal(fs.readFileSync(file, 'utf8'), '{truncated');
    pass('corrupt personal state fails closed and is never replaced with an empty desk');
  }
  console.log(`ALL PASS (${checks} behavioral groups)`);
} finally {
  const resolved = path.resolve(fixture);
  assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep));
  fs.rmSync(resolved, { recursive: true, force: true });
}
