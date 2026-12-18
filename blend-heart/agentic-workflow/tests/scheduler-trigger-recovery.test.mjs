import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { schedulerTick } from '../../.opencode/lib/bh-batch-scheduler-lib.js';
import { listAllRunsFull, patchRun } from '../../.opencode/lib/bh-batch-runs-lib.js';
import { writeJobsDoc } from '../../.opencode/lib/bh-batch-jobs-lib.js';
import { enqueueTrigger, listTriggers, readTriggerDispatch } from '../../.opencode/lib/bh-batch-trigger-lib.js';

const snapshot = { id: 'manual-batch', kind: 'script', name: 'manual trigger recovery' };
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'bh-trigger-recovery-'));
  const previous = process.env.BH_BATCH_STUB;
  process.env.BH_BATCH_STUB = '1';
  t.after(() => {
    if (previous === undefined) delete process.env.BH_BATCH_STUB;
    else process.env.BH_BATCH_STUB = previous;
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}
const schedulerModule = new URL('../../.opencode/lib/bh-batch-scheduler-lib.js', import.meta.url).href;
const runsModule = new URL('../../.opencode/lib/bh-batch-runs-lib.js', import.meta.url).href;

test('a process exit after durable first-topic success resumes only the remaining topic', async t => {
  const root = fixture(t);
  enqueueTrigger(root, { jobSnapshot: snapshot, topicIds: ['one', 'two'] });
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { schedulerTick } from ${JSON.stringify(schedulerModule)};
    import { patchRun } from ${JSON.stringify(runsModule)};
    const root = process.argv[1];
    await schedulerTick(root, { executeRunner: async run => {
      patchRun(root, run.id, { status: 'success' });
      process.exit(78);
    } });
  `, root], { encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  assert.equal(child.status, 78, child.stderr);
  const [saved] = listAllRunsFull(root);
  assert.equal(saved.status, 'success');
  assert.equal(saved.topicId, 'one');
  assert.equal(listTriggers(root).length, 1);
  const executed = [];
  const next = await schedulerTick(root, { executeRunner: async run => {
    executed.push(run.topicId);
    patchRun(root, run.id, { status: 'success' });
  } });
  assert.deepEqual(executed, ['two']);
  assert.match(saved.triggerId, /^queue-item:[a-f\d]{64}$/);
  assert.equal(readTriggerDispatch(root, saved.triggerId).marker.runId, saved.id);
  const rows = listAllRunsFull(root);
  assert.equal(rows.length, 2);
  assert.equal(new Set(rows.map(row => row.triggerId)).size, 2);
  assert.deepEqual(next.triggerBlocks, []);
  assert.equal(listTriggers(root).length, 0);
});

test('a saved ambiguous dispatch is held and never routed through automatic retry', async t => {
  const root = fixture(t);
  writeJobsDoc(root, { jobs: [{ ...snapshot, enabled: true, maxRetries: 2, schedule: '0 0 * * *' }] });
  enqueueTrigger(root, { jobId: snapshot.id, topicIds: ['one', 'two'] });
  await assert.rejects(schedulerTick(root, { executeRunner: async () => {
    throw new Error('interrupted before execution could be confirmed');
  } }), /before execution/);
  const [saved] = listAllRunsFull(root);
  const invalidLaunch = async () => assert.fail('Should not re-dispatch an ambiguous trigger');
  const waiting = await schedulerTick(root, { executeRunner: invalidLaunch });
  assert.equal(waiting.triggerBlocks[0]?.status, 'running');
  assert.equal(waiting.triggerBlocks[0]?.runId, saved.id);

  patchRun(root, saved.id, { status: 'orphan_failed', finishedAt: '2000-01-01T00:00:00Z' });
  const recovered = await schedulerTick(root, { executeRunner: invalidLaunch });
  assert.equal(recovered.triggerBlocks[0]?.status, 'orphan_failed');
  assert.equal(recovered.retried.length, 0);
  assert.equal(listTriggers(root).length, 1);
  assert.equal(listAllRunsFull(root).length, 1);

  patchRun(root, saved.id, { status: 'cancelled' });
  const executed = [];
  await schedulerTick(root, { executeRunner: async run => {
    executed.push(run.topicId);
    patchRun(root, run.id, { status: 'success' });
  } });
  assert.deepEqual(executed, ['two']);
  assert.equal(listTriggers(root).length, 0);
});

test('a changed queue binding blocks instead of assigning the original dispatch to a different topic', async t => {
  const root = fixture(t);
  const queued = enqueueTrigger(root, { jobSnapshot: snapshot, topicIds: ['one', 'two'] });
  await assert.rejects(schedulerTick(root, { executeRunner: async run => {
    patchRun(root, run.id, { status: 'success' });
    throw new Error('interrupted after success');
  } }), /after success/);
  const stale = JSON.parse(readFileSync(queued.path, 'utf8'));
  writeFileSync(queued.path, JSON.stringify({ ...stale, topicIds: ['changed', 'two'], file: 'different.json' }));
  const result = await schedulerTick(root, { executeRunner: async () => assert.fail('binding mismatch must pause') });
  assert.equal(result.triggerBlocks[0]?.reason, 'dispatch_binding_mismatch');
  assert.equal(result.triggerBlocks[0]?.file, queued.file);
  assert.equal(result.triggerBlocks[0]?.topicId, 'changed');
  assert.equal(listTriggers(root).length, 1);
  assert.equal(listAllRunsFull(root).length, 1);
});

for (const mode of ['corrupt run', 'missing run', 'unreadable marker']) {
  test(`held trigger never dispatches again when it has ${mode}`, async t => {
    const root = fixture(t);
    enqueueTrigger(root, { jobSnapshot: snapshot, topicIds: ['one', 'two'] });
    const execution = [];
    await assert.rejects(schedulerTick(root, { executeRunner: async run => {
      execution.push(run.topicId);
      assert.equal(readTriggerDispatch(root, run.triggerId).marker.runId, run.id);
      patchRun(root, run.id, { status: 'success' });
      throw new Error('interrupted after successful dispatch before dequeue');
    } }), /before dequeue/);
    const [saved] = listAllRunsFull(root);
    const runPath = join(root, 'control/batch/runs', saved.id + '.json');
    if (mode === 'missing run') rmSync(runPath);
    else if (mode === 'corrupt run') writeFileSync(runPath, '{');
    else writeFileSync(join(root, 'control/batch/trigger-dispatch',
      saved.triggerId.slice('queue-item:'.length) + '.json'), '{');

    const next = await schedulerTick(root, { executeRunner: async run => execution.push(run.topicId) });
    const expected = mode === 'unreadable marker' ? 'dispatch_marker_unreadable' : 'dispatch_run_unavailable';
    assert.equal(next.triggerBlocks[0]?.reason, expected);
    assert.equal(next.triggerBlocks[0]?.topicId, 'one');
    if (mode !== 'unreadable marker') assert.equal(next.triggerBlocks[0]?.runId, saved.id);
    assert.equal(next.retried.length, 0);
    assert.deepEqual(execution, ['one']);
    assert.equal(listTriggers(root).length, 1);
  });
}

test('process exit after run write but before marker publication never launches work', async t => {
  const root = fixture(t);
  enqueueTrigger(root, { jobSnapshot: snapshot, topicIds: ['one', 'two'] });
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs';
    import { schedulerTick } from ${JSON.stringify(schedulerModule)};
    const rename = fs.renameSync;
    fs.renameSync = (source, target) => {
      if (target.includes('trigger-dispatch') && target.endsWith('.json')) process.exit(85);
      return rename(source, target);
    };
    await schedulerTick(process.argv[1], { executeRunner: async () => process.exit(86) });
  `, root], { encoding: 'utf8', env: { ...process.env, NODE_TEST_CONTEXT: undefined } });
  assert.equal(child.status, 85, child.stderr);
  const [saved] = listAllRunsFull(root);
  assert.equal(saved.status, 'running');
  assert.equal(saved.topicId, 'one');
  assert.equal(readTriggerDispatch(root, saved.triggerId).state, 'absent');

  const waiting = await schedulerTick(root, { executeRunner: async () => assert.fail('cannot relaunch') });
  assert.equal(waiting.triggerBlocks[0]?.runId, saved.id);
  assert.equal(waiting.triggerBlocks[0]?.reason, 'dispatch_unconfirmed');
  assert.equal(readTriggerDispatch(root, saved.triggerId).marker.runId, saved.id);
  assert.equal(listTriggers(root).length, 1);

  patchRun(root, saved.id, { status: 'cancelled' });
  const execution = [];
  await schedulerTick(root, { executeRunner: async run => {
    execution.push(run.topicId);
    patchRun(root, run.id, { status: 'success' });
  } });
  assert.deepEqual(execution, ['two']);
  assert.equal(listTriggers(root).length, 0);
});
