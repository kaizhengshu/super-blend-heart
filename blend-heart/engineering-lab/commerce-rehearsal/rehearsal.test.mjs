import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startCommercePlatform } from './platform.mjs';
import { scenarios } from './seeds.mjs';

async function setup(t, options = {}) {
  const evidenceDir = await mkdtemp(join(tmpdir(), 'bh-commerce-rehearsal-'));
  t.after(() => rm(evidenceDir, { recursive: true, force: true }));
  const platform = await startCommercePlatform({ evidenceDir, ...options });
  t.after(platform.close);
  return { evidenceDir, platform };
}

function request(platform, path, init = {}, headers = {}) {
  return fetch(platform.url + path, { ...init, headers: { authorization: 'Bearer ' + platform.token, ...headers } });
}
async function run(platform, scenario, suffix = '') {
  const result = await request(platform, '/v1/scenarios/' + scenario + '/run' + suffix, { method: 'POST' });
  assert.equal(result.status, 200);
  const report = await result.json();
  assert.equal(result.headers.get('x-trace-id'), report.traceId);
  return report;
}

test('all six workflows exercise separately addressed systems, fixed seeds, and real assertions', async t => {
  const { platform, evidenceDir } = await setup(t);
  const catalogue = await (await request(platform, '/v1/scenarios')).json();
  assert.equal(catalogue.scenarios.length, 6);
  for (const definition of scenarios) {
    const report = await run(platform, definition.id);
    assert.equal(report.status, 'passed', report.error);
    assert.deepEqual(new Set(report.contacted), new Set(definition.systems));
    assert.deepEqual(report.observed, definition.expected);
    assert.ok(report.steps.length >= 3);
    assert.ok(report.steps.every((row, index) => row.number === index + 1 && row.traceId === report.traceId &&
      /^[a-f0-9]{64}$/.test(row.responseDigest)));
    assert.deepEqual(JSON.parse(await readFile(join(evidenceDir, report.traceId + '.json'), 'utf8')), report);
  }
});

test('legacy quote variant is disabled by default; enabled control is a real false → true replay', async t => {
  const base = '/v1/scenarios/coupon-quote/run?variant=coupon-cap-legacy';
  const { platform: disabled } = await setup(t);
  assert.equal((await request(disabled, base, { method: 'POST' })).status, 422);
  const { platform: enabled } = await setup(t, { enableLegacyCoupon: true });
  const bad = await run(enabled, 'coupon-quote', '?variant=coupon-cap-legacy');
  assert.equal(bad.status, 'failed');
  assert.equal(bad.observed.discount, 1000);
  assert.equal(bad.assertions.find(row => row.key === 'discount').pass, false);
  const good = await run(enabled, 'coupon-quote');
  assert.equal(good.status, 'passed');
  assert.equal(good.observed.discount, 1500);
  assert.equal(good.seedDigest, bad.seedDigest);
  assert.notEqual(good.traceId, bad.traceId);
  assert.notEqual(good.digest, bad.digest);
  assert.equal((await request(enabled, '/v1/scenarios/return-refund/run?variant=coupon-cap-legacy', { method: 'POST' })).status, 422);
});

test('platform accepts only local authenticated fixed-seed calls and cannot take arbitrary inputs', async t => {
  const { platform } = await setup(t);
  const base = '/v1/scenarios/coupon-quote/run';
  assert.match(platform.url, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal((await fetch(platform.url + base, { method: 'POST' })).status, 401);
  assert.equal((await request(platform, base, { method: 'POST', body: JSON.stringify({ url: 'https://example.invalid/' }) },
    { 'content-type': 'application/json' })).status, 422);
  assert.equal((await request(platform, base + '?address=https://example.invalid', { method: 'POST' })).status, 422);
  assert.equal((await request(platform, base + '?variant=candidate&variant=candidate', { method: 'POST' })).status, 422);
  assert.equal((await request(platform, '/v1/scenarios/unsupported/run', { method: 'POST' })).status, 404);
});

test('each simulation is isolated and verification evidence is readable after process-local state resets', async t => {
  const { platform, evidenceDir } = await setup(t);
  const [left, right] = await Promise.all([run(platform, 'flash-stock'), run(platform, 'flash-stock')]);
  assert.notEqual(left.traceId, right.traceId);
  assert.deepEqual(left.observed, right.observed);
  const reopened = await startCommercePlatform({ evidenceDir });
  t.after(reopened.close);
  const fetchEvidence = id => request(reopened, '/v1/traces/' + id);
  assert.deepEqual(await (await fetchEvidence(left.traceId)).json(), left);
  await writeFile(join(evidenceDir, right.traceId + '.json'), JSON.stringify({ ...right, status: 'failed' }));
  assert.equal((await fetchEvidence(right.traceId)).status, 404);
});
