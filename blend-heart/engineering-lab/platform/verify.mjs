import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { startQA } from './qa.mjs';

const gates = ['requirements', 'design', 'development', 'review', 'ci', 'package', 'deploy', 'e2e', 'health'];
const options = { project: 'mall', gate: 'all' };
for (let i = 2; i < process.argv.length; i += 2) {
  const flag = process.argv[i];
  if (!['--out', '--project', '--gate', '--source'].includes(flag) || !process.argv[i + 1]) {
    console.error('Usage: node verify.mjs --out /absolute [--project mall|inventory|fulfillment] [--source /absolute/project] [--gate <gate>|all]');
    process.exit(2);
  }
  options[flag.slice(2)] = process.argv[i + 1];
}
const { out, project, gate, source: selectedSource } = options;
if (!out || !isAbsolute(out) || !['mall', 'inventory', 'fulfillment'].includes(project) ||
    (gate !== 'all' && !gates.includes(gate)) || (selectedSource && !isAbsolute(selectedSource))) {
  console.error('Invalid --out, --project, --source or --gate');
  process.exit(2);
}

const source = selectedSource || fileURLToPath(new URL('../projects/' + project + '/', import.meta.url));
const spec = JSON.parse(await readFile(join(source, 'service.json'), 'utf8'));
spec.cases = JSON.parse(await readFile(new URL('./cases/' + project + '.json', import.meta.url), 'utf8'));
if (spec.id !== project) throw new Error('Source project ID does not match --project');
await mkdir(out, { recursive: true });
const target = resolve(out);
const packaged = ['server.mjs', 'domain.mjs', 'service.json', 'package.json'];
const sha = data => createHash('sha256').update(data).digest('hex');
const iso = () => new Date().toISOString();
const readable = value => JSON.stringify(value, null, 2);
const childEnv = Object.fromEntries(['PATH', 'Path', 'SystemRoot', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'TZ']
  .filter(key => process.env[key] !== undefined).map(key => [key, process.env[key]]));
const run = (args, settings = {}) => {
  const child = spawnSync(process.execPath, args, { cwd: source, env: childEnv,
    encoding: 'utf8', timeout: 30000, ...settings });
  return { ok: child.status === 0, exit: child.status, log: (child.stdout ?? '') + (child.stderr ?? ''),
    error: child.error?.message };
};
const requireOk = (condition, message) => { if (!condition) throw new Error(message); };
const sourceBytes = async () => Object.fromEntries(await Promise.all(packaged.map(async name =>
  [name, (await readFile(join(source, name))).toString('base64')])));
const sourceSha = async () => sha(readable({
  files: await sourceBytes(),
  tests: sha(await readFile(join(source, 'domain.test.mjs'))),
}));
const caseSha256 = sha(readable(spec.cases));

async function write(name, report) {
  await writeFile(join(target, name + '.json'), readable(report) + '\n');
  const heading = report.label ?? name;
  const body = report.details ?? {};
  const resultLine = name === 'verification'
    ? (report.gates ?? []).map(g => `- ${g.label}: ${g.ok ? '通过' : '失败'}`).join('\n')
    : (body.results ?? []).map(x => `- ${x.id} ${x.title}: ${x.pass ? '通过' : '失败'}，HTTP ${x.status}`).join('\n');
  await writeFile(join(target, name + '.md'), `# ${heading}\n\n项目：${spec.name}\n\n结论：${report.ok ? '通过' : '失败'}\n\n证据时间：${report.at}\n\n` +
    (report.error ? `失败原因：${report.error}\n\n` : '') + (resultLine ? resultLine + '\n\n' : '') +
    '```json\n' + readable(body) + '\n```\n');
}

async function review() {
  const checks = [];
  for (const name of ['server.mjs', 'domain.mjs', 'domain.test.mjs']) {
    const script = await readFile(join(source, name), 'utf8');
    const syntax = run(['--check', name]);
    const tabs = script.split('\n').flatMap((line, index) => (line.includes('\t') || / +$/.test(line)) ? [index + 1] : []);
    checks.push({ file: name, syntax: syntax.ok, whitespaceIssues: tabs, log: syntax.log });
  }
  return { ok: checks.every(x => x.syntax && x.whitespaceIssues.length === 0), evidence: '自动代码审查检查项，不视为真人 CR', checks };
}
async function ci() {
  const reviewEvidence = await review();
  const unit = run(['--test', '--experimental-test-coverage', '--test-coverage-lines=90',
    '--test-coverage-branches=80', '--test-coverage-functions=90', 'domain.test.mjs']);
  const counts = Object.fromEntries(['tests', 'pass', 'fail'].map(key =>
    [key, Number(unit.log.match(new RegExp('(?:#|ℹ) ' + key + ' (\\d+)'))?.[1] ?? 0)]));
  return { ok: reviewEvidence.ok && unit.ok && counts.tests > 0 && counts.pass === counts.tests,
    counts, thresholds: { line: 90, branch: 80, function: 90 }, review: reviewEvidence, log: unit.log };
}

async function prior(name, { required = true } = {}) {
  try {
    const report = JSON.parse(await readFile(join(target, name + '.json'), 'utf8'));
    requireOk(report.gate === name && report.project === project && report.ok === true, '同一次验证中的 ' + name + ' 未通过');
    return report;
  } catch (error) {
    if (error.code === 'ENOENT' && !required) return null;
    if (error.code === 'ENOENT') throw new Error('缺少同一次验证的 ' + name + '.json，请先执行该门禁');
    throw error;
  }
}

async function pack() {
  const sourceSha256 = await sourceSha();
  const files = await sourceBytes();
  for (const gateName of ['development', 'review', 'ci']) {
    const report = await prior(gateName, { required: false });
    if (report) requireOk(report.sourceSha256 === sourceSha256, '打包源代码或测试与 ' + gateName + ' 门禁不一致');
  }
  const fileHashes = Object.fromEntries(Object.entries(files).map(([key, value]) => [key, sha(Buffer.from(value, 'base64'))]));
  const bundle = gzipSync(readable({ schemaVersion: 1, project, sourceSha256, files, fileHashes }));
  const digest = sha(bundle);
  const artifact = join(target, project + '-' + digest + '.package.gz');
  await writeFile(artifact, bundle);
  return { ok: true, artifact, digest, fileHashes, sourceSha256, bytes: bundle.length };
}

async function unpack(release) {
  requireOk(/^[a-f0-9]{64}$/.test(release.digest) && release.sourceSha256 === await sourceSha(),
    '待部署的安装包不是当前已打包的源代码版本');
  const bytes = await readFile(join(target, project + '-' + release.digest + '.package.gz'));
  requireOk(sha(bytes) === release.digest, '安装包摘要不匹配');
  const bundle = JSON.parse(gunzipSync(bytes).toString('utf8'));
  requireOk(bundle.schemaVersion === 1 && bundle.project === project && bundle.sourceSha256 === release.sourceSha256 &&
    JSON.stringify(Object.keys(bundle.files).sort()) === JSON.stringify([...packaged].sort()), '安装包清单不匹配');
  const dir = join(target, 'staging', release.digest);
  await mkdir(dir, { recursive: true });
  for (const name of packaged) {
    const file = Buffer.from(bundle.files[name], 'base64');
    requireOk(sha(file) === bundle.fileHashes[name], '安装包文件摘要不对：' + name);
    await writeFile(join(dir, name), file);
  }
  return dir;
}

async function startStaging(release) {
  const dir = await unpack(release);
  const child = spawn(process.execPath, ['server.mjs'], { cwd: dir,
    env: { ...childEnv, PORT: '0', LAB_ENV: 'staging', LAB_BUILD_SHA: release.digest },
    stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  child.stderr.on('data', chunk => { log += chunk; });
  try {
    const initial = await new Promise((resolveReady, reject) => {
      let buffer = '';
      const timer = setTimeout(() => reject(new Error('测试环境启动超时')), 7000);
      child.on('error', error => { clearTimeout(timer); reject(error); });
      child.on('exit', code => { clearTimeout(timer); reject(new Error('测试环境提前退出 ' + code + ' ' + log)); });
      child.stdout.on('data', chunk => {
        buffer += chunk;
        if (buffer.includes('\n')) {
          clearTimeout(timer);
          try { resolveReady(JSON.parse(buffer.slice(0, buffer.indexOf('\n')))); }
          catch (error) { reject(error); }
        }
      });
    });
    return { ...initial, dir, release, stop: () => new Promise(done => {
      if (child.exitCode !== null || child.signalCode !== null) return done();
      child.once('close', done);
      child.kill();
    }) };
  } catch (error) {
    child.kill();
    throw error;
  }
}

async function fetchJson(url, init) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(6000) });
  return { status: response.status, data: await response.json() };
}
async function checkHealth(stage) {
  const started = performance.now();
  const { status, data } = await fetchJson(stage.url + '/healthz');
  return { ok: status === 200 && data.ready === true && data.project === project &&
    data.build === stage.release.digest && data.environment === 'staging',
  status, data, elapsedMs: Math.round(performance.now() - started) };
}
async function performE2E(stage) {
  const discovered = await fetchJson(stage.url + '/openapi.json');
  requireOk(discovered.status === 200, '测试环境 OpenAPI 获取失败');
  const qa = await startQA({ project: spec, openapi: discovered.data });
  try {
    const inventory = await fetchJson(qa.base + '/cases');
    requireOk(inventory.status === 200, '用例平台读取用例失败');
    for (const item of inventory.data.cases) {
      const begin = performance.now();
      const actual = await fetchJson(stage.url + inventory.data.endpoint, { method: 'POST',
        headers: { 'content-type': item.contentType ?? 'application/json' }, body: JSON.stringify(item.body) });
      const stored = await fetchJson(qa.base + '/results', { method: 'POST',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify({
          id: item.id, status: actual.status, body: actual.data, elapsedMs: Math.round(performance.now() - begin),
        }) });
      requireOk(stored.status === 201, '用例平台拒绝测试结果：' + item.id);
    }
    const summary = await fetchJson(qa.base + '/results');
    requireOk(summary.status === 200, '用例平台读取结果失败');
    const { results, passed, total, complete } = summary.data;
    return { ok: complete && total > 0 && passed === total, suiteId: qa.suiteId,
      mode: '真实 HTTP API 黑盒端到端，非浏览器 UI；QA 平台为本地模拟服务',
      api: inventory.data.endpoint, build: stage.release.digest, results, passed, total };
  } finally { await qa.close(); }
}

const names = {
  requirements: '需求与验收条件', design: '接口与方案设计', development: '实现与源文件基线', review: '代码规范与自动 CR',
  ci: 'CI、单元测试与覆盖率', package: '打包及摘要', deploy: '测试环境部署', e2e: '真实 API 端到端测试报告',
  health: '测试环境健康检查',
};
let release;
let stage;
async function activeStage() {
  release ??= (await prior('package')).details;
  return stage ??= await startStaging(release);
}

const checks = {
  requirements: async () => ({ ok: !!spec.feature && spec.cases.length > 0, requirement: spec.feature,
    cases: spec.cases.map(({ id, title, expected, status }) => ({ id, title, expected, status })) }),
  design: async () => ({ ok: spec.path.startsWith('/api/') && spec.successFields.length > 0, endpoint: 'POST ' + spec.path,
    architecture: 'HTTP 入口验证协议与体积；业务模块按商品价和优惠规则生成结果；错误有可测试的状态码和机器标识。',
    successFields: spec.successFields, independentFrom: '没有接入真实订单、付款、客户数据或仓库部署' }),
  development: async () => ({ ok: true, sourceSha256: await sourceSha(), files: packaged }),
  review, ci,
  package: async () => release ??= await pack(),
  deploy: async () => {
    const running = await activeStage();
    const health = await checkHealth(running);
    return { ok: health.ok, deployment: running.dir, build: running.release.digest,
      environment: 'isolated local staging', health, note: '结束后停止本次测试环境；保留可重启的部署目录' };
  },
  e2e: async () => performE2E(await activeStage()),
  health: async () => checkHealth(await activeStage()),
};

const results = [];
const runSourceSha = await sourceSha();
try {
  for (const name of gate === 'all' ? gates : [gate]) {
    let result;
    try {
      const details = await checks[name]();
      requireOk(runSourceSha === await sourceSha(), '验证期间源代码或测试发生变动');
      result = { gate: name, label: names[name], ok: details.ok === true, at: iso(), project,
        sourceSha256: runSourceSha, caseSha256, details };
      if (!result.ok) result.error = names[name] + '未通过';
    } catch (error) {
      result = { gate: name, label: names[name], ok: false, at: iso(), project,
        sourceSha256: runSourceSha, caseSha256, error: error.message };
    }
    await write(name, result);
    results.push(result);
    if (!result.ok) break;
  }
  const ok = results.every(r => r.ok);
  const summary = { ok, label: '研发验证证据', at: iso(), project,
    gates: results.map(({ gate: step, label, ok: passed }) => ({ gate: step, label, ok: passed })),
    details: { selectedGate: gate, sourceSha256: runSourceSha, caseSha256,
      e2e: results.find(x => x.gate === 'e2e')?.details?.passed,
      unit: results.find(x => x.gate === 'ci')?.details?.counts } };
  if (gate === 'all') await write('verification', summary);
  console.log(JSON.stringify({ ...summary, evidence: target }));
  if (!ok) process.exitCode = 1;
} finally {
  if (stage) await stage.stop();
}
