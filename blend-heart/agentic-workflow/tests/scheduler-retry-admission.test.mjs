import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { schedulerTick } from '../../.opencode/lib/bh-batch-scheduler-lib.js';
import { writeJobsDoc } from '../../.opencode/lib/bh-batch-jobs-lib.js';
import { countRunningAgentRuns, createRunRecord, patchRun, readRun } from '../../.opencode/lib/bh-batch-runs-lib.js';

const job = (id, info = {}) => ({ id, name: id, kind: 'prompt', schedule: '0 0 * * *',
  enabled: true, maxRetries: 1, ...info });

function fixture(t, jobs, config = '') {
  const root = mkdtempSync(join(tmpdir(), 'bh-retry-admission-'));
  const previous = process.env.BH_BATCH_STUB;
  process.env.BH_BATCH_STUB = '1';
  t.after(() => {
    if (previous === undefined) delete process.env.BH_BATCH_STUB;
    else process.env.BH_BATCH_STUB = previous;
    rmSync(root, { recursive: true, force: true });
  });
  writeJobsDoc(root, { jobs });
  const configDir = join(root, 'control/batch');
  mkdirSync(configDir, { recursive: true });
  writeFileSync(join(configDir, 'scheduler.yaml'), config + '\n');
  return root;
}

function failed(root, id, patch = {}) {
  const run = createRunRecord(root, { jobId: id, status: 'opencode_disconnected', kind: 'prompt', ...patch });
  patchRun(root, run.id, { finishedAt: new Date(new Date(2026, 11, 18, 12, 16).getTime() - 180_000).toISOString() });
  return run;
}
function busy(root, patch = {}) {
  return createRunRecord(root, { jobId: 'busy', status: 'running', kind: 'prompt', ...patch });
}
const tick = root => schedulerTick(root, { now: new Date(2026, 11, 18, 12, 16) });
const finish = (root, run) => patchRun(root, run.id, { status: 'success' });

test('retry honors a full worker pool and preserves budget until it can actually start', async t => {
  const root = fixture(t, [job('retry', { timeoutMs: 600000, model: 'example/model' })], 'globalMaxRunning: 1');
  const parent = failed(root, 'retry');
  const occupant = busy(root);
  assert.equal((await tick(root)).retried.length, 0);
  assert.equal(readRun(root, parent.id).retried, undefined);
  assert.equal(countRunningAgentRuns(root), 1);
  finish(root, occupant);
  const { retried: [entry] } = await tick(root);
  assert.ok(entry);
  assert.equal(entry.run.attempt, 2);
  assert.equal(entry.run.triggerId, parent.id);
  assert.equal(entry.run.timeoutMs, 600000);
  assert.equal(entry.run.model, 'example/model');
  assert.equal((await tick(root)).retried.length, 0);
});

test('several ready retries recheck the global limit after each admission', async t => {
  const root = fixture(t, [job('first'), job('second')], 'globalMaxRunning: 2');
  failed(root, 'first');
  failed(root, 'second');
  busy(root);
  const admitted = (await tick(root)).retried;
  assert.equal(admitted.length, 1);
  assert.equal(countRunningAgentRuns(root), 2);
  finish(root, admitted[0].run);
  const subsequently = (await tick(root)).retried;
  assert.equal(subsequently.length, 1);
  assert.notEqual(subsequently[0].run.jobId, admitted[0].run.jobId);
});

test('retry waits for topic, retained review workspace, and conflicting Pack without consuming budget', async t => {
  const root = fixture(t, [job('retry', { kind: 'workflow', packId: 'original-pack',
    topicId: 'current', systemIds: ['shop'] })], 'globalMaxRunning: 10');
  const parent = failed(root, 'retry', { topicId: 'original-topic', packId: 'original-pack' });
  const topic = busy(root, { topicId: 'original-topic' });
  assert.equal((await tick(root)).retried.length, 0);
  finish(root, topic);

  const reviewer = busy(root, { status: 'pending_supervisor', resources: ['system:shop'] });
  assert.equal((await tick(root)).retried.length, 0);
  finish(root, reviewer);

  const pack = busy(root, { packId: 'other-pack' });
  assert.equal((await tick(root)).retried.length, 0);
  assert.equal(readRun(root, parent.id).retried, undefined);
  finish(root, pack);

  const { retried: [entry] } = await tick(root);
  assert.ok(entry);
  assert.equal(entry.run.topicId, 'original-topic');
  assert.equal(entry.run.packId, 'original-pack');
  assert.deepEqual(entry.run.resources, ['system:shop']);
  assert.equal(readRun(root, parent.id).retried, 'true');
});
