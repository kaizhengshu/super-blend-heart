import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';
import { startCommercePlatform } from './platform.mjs';
import { scenarios, seedVersion } from './seeds.mjs';

const { values } = parseArgs({ options: { out: { type: 'string' }, 'probe-legacy': { type: 'boolean' } } });
assert.ok(values.out && isAbsolute(values.out), '--out 需要绝对路径');
const out = values.out;
await mkdir(out, { recursive: true, mode: 0o700 });
const platform = await startCommercePlatform({ evidenceDir: join(out, 'traces'), enableLegacyCoupon: !!values['probe-legacy'] });
const call = async (id, variant) => {
  const response = await fetch(platform.url + '/v1/scenarios/' + id + '/run' +
    (variant ? '?variant=' + variant : ''), { method: 'POST', headers: { authorization: 'Bearer ' + platform.token } });
  assert.equal(response.status, 200, '场景接口失败 ' + id);
  const row = await response.json();
  assert.equal(response.headers.get('x-trace-id'), row.traceId);
  return row;
};
try {
  const results = [];
  for (const { id } of scenarios) results.push(await call(id));
  let legacy;
  if (values['probe-legacy']) {
    const row = await call('coupon-quote', 'coupon-cap-legacy');
    legacy = { traceId: row.traceId, digest: row.digest, verdict: row.status,
      actualCapCents: row.observed.discount, expectedCapCents: 1500,
      rejectionObserved: row.status === 'failed' && row.observed.discount === 1000 };
  }
  const passed = results.every(row => row.status === 'passed') && (!legacy || legacy.rejectionObserved);
  const summary = { passed, seedVersion, synthetic: true, cases: results.map(({ scenarioId, title, traceId, digest,
    seedDigest, status, contacted, steps, assertions }) => ({ scenarioId, title, traceId, digest, seedDigest, status,
      contacted, requests: steps.length, passedAssertions: assertions.filter(row => row.pass).length,
      totalAssertions: assertions.length })), ...(legacy && { legacy }) };
  await writeFile(join(out, 'seeds.json'), JSON.stringify({ seedVersion, scenarios }, null, 2) + '\n', { mode: 0o600 });
  await writeFile(join(out, 'commerce-summary.json'), JSON.stringify(summary, null, 2) + '\n', { mode: 0o600 });
  const rows = summary.cases.map(row => `| ${row.title} | ${row.status} | ${row.contacted.join(' / ')} | ${row.requests} | ${row.passedAssertions}/${row.totalAssertions} | [${row.traceId}](traces/${row.traceId}.json) |`).join('\n');
  const negative = legacy ? `\n旧版对照：${legacy.actualCapCents} 分（应为 1500），判定 ${legacy.verdict}，[追踪回执](traces/${legacy.traceId}.json)。\n` : '';
  await writeFile(join(out, 'commerce-summary.md'), '# 多系统演练验收\n\n运行的是隔离的真实 HTTP 调用；业务、款项和地址都是合成数据，不连接真实系统。\n\n' +
    '| 场景 | 结果 | 系统 | HTTP 调用 | 断言 | 可核对证据 |\n| --- | --- | --- | --- | --- | --- |\n' + rows + '\n' + negative,
  { mode: 0o600 });
  console.log(JSON.stringify(summary));
  if (!passed) process.exitCode = 1;
} finally { await platform.close(); }
