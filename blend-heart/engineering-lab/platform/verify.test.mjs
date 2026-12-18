import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const runner = fileURLToPath(new URL('./verify.mjs', import.meta.url));
const source = fileURLToPath(new URL('../projects/mall/', import.meta.url));
const json = async path => JSON.parse(await readFile(path, 'utf8'));
async function temp(t) {
  const path = await mkdtemp(join(tmpdir(), 'bh-release-check-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test('one full run deploys and tests identical package bytes', async t => {
  const out = await temp(t);
  await run(process.execPath, [runner, '--out', out]);
  const all = await json(join(out, 'verification.json'));
  assert.equal(all.ok, true);
  assert.equal(all.gates.length, 9);
  const packageEvidence = await json(join(out, 'package.json'));
  for (const name of ['development', 'review', 'ci', 'deploy', 'e2e', 'health']) {
    const gate = await json(join(out, name + '.json'));
    assert.equal(gate.sourceSha256, packageEvidence.sourceSha256);
  }
  const { details: e2e } = await json(join(out, 'e2e.json'));
  assert.equal(e2e.build, packageEvidence.details.digest);
  assert.equal(e2e.total, 10);
  assert.equal(e2e.passed, 10);
});

test('discrete deploy requires package and rejects blob modification', async t => {
  const out = await temp(t);
  const gate = name => run(process.execPath, [runner, '--out', out, '--gate', name]);
  await assert.rejects(gate('deploy'), { code: 1 });
  assert.match((await json(join(out, 'deploy.json'))).error, /缺少同一次验证的 package\.json/);
  await gate('package');
  const { details: release } = await json(join(out, 'package.json'));
  await writeFile(release.artifact, 'corrupt');
  await assert.rejects(gate('deploy'), { code: 1 });
  assert.match((await json(join(out, 'deploy.json'))).error, /安装包摘要不匹配/);
});

test('bad checkout discount fails outside the source process and records exact case', async t => {
  const tempRoot = await temp(t);
  const altered = join(tempRoot, 'altered-project');
  const out = join(tempRoot, 'evidence');
  await cp(source, altered, { recursive: true });
  const file = join(altered, 'domain.mjs');
  await writeFile(file, (await readFile(file, 'utf8')).replace('cap: 1500', 'cap: 1400'));
  const verify = gate => run(process.execPath, [runner, '--out', out, '--source', altered, '--gate', gate]);
  await verify('package');
  await assert.rejects(verify('e2e'), { code: 1 });
  const result = await json(join(out, 'e2e.json'));
  assert.equal(result.ok, false);
  assert.equal(result.details.passed, 9);
  assert.equal(result.details.total, 10);
  assert.equal(result.details.results.find(x => x.id === 'MALL-02').pass, false);
});

test('packaging refuses source changed after recorded review gate', async t => {
  const tempRoot = await temp(t);
  const altered = join(tempRoot, 'altered-project');
  const out = join(tempRoot, 'evidence');
  await cp(source, altered, { recursive: true });
  const verify = gate => run(process.execPath, [runner, '--out', out, '--source', altered, '--gate', gate]);
  await verify('review');
  const file = join(altered, 'domain.mjs');
  await writeFile(file, (await readFile(file, 'utf8')) + '\n// Change after review\n');
  await assert.rejects(verify('package'), { code: 1 });
  assert.match((await json(join(out, 'package.json'))).error, /与 review 门禁不一致/);
});
