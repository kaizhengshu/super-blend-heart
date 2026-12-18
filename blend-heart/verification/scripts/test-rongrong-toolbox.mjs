import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { getToolbox, executeToolbox } from '../../bh-agent/personal/toolbox/index.mjs';
import { markdownText } from '../../bh-agent/personal/toolbox/format.mjs';
import { handlePersonalRoute, checkPersonalRequest } from '../../bh-agent/personal/routes.mjs';
import { addCommitment, appendInbox, updatePersonalState, personalDir } from '../../bh-agent/personal/store.mjs';
import { writeRun, readRun } from '../../.opencode/lib/bh-batch-runs-lib.js';

// Local fixtures only: no user's personal state, live model, scheduler, or remote service.
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-toolbox-'));
const now = new Date('2026-12-15T10:00:00+08:00');
let checks = 0;
const root = name => { const directory = path.join(base, name); fs.mkdirSync(directory); return directory; };
const pass = name => { checks++; console.log(`PASS ${name}`); };
const query = (directory, id, at = now) => executeToolbox(directory, id, {}, { now: at });
const item = (directory, title, dueAt, extra = {}) => addCommitment(directory, { title, dueAt, kind: 'research', instruction: '', ...extra });
const run = (directory, id, status, at, extra = {}) => writeRun(directory, { id, jobId: `job-${id}`, jobName: id, status, startedAt: at, finishedAt: at, ...extra });
function inbox(directory, values) { updatePersonalState(directory, state => { for (const value of values) appendInbox(state, value); }); }
function tree(directory) {
  const result = {};
  function read(current, prefix = '') {
    for (const entry of fs.readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const key = `${prefix}${entry.name}`;
      if (entry.isDirectory()) { result[`${key}/`] = 'directory'; read(path.join(current, entry.name), `${key}/`); }
      else result[key] = createHash('sha256').update(fs.readFileSync(path.join(current, entry.name))).digest('hex');
    }
  }
  read(directory); return result;
}
const errorStatus = (callback, status) => assert.throws(callback, error => error.status === status);
let server;

try {
  {
    const catalog = getToolbox();
    assert.equal(catalog.version, 1);
    assert.deepEqual(catalog.tools.map(tool => tool.id), ['today', 'attention', 'results', 'work-summary', 'workspace-status', 'new-reminder', 'new-research', 'remember']);
    assert.equal(catalog.tools.filter(tool => tool.kind === 'query').length, 5);
    assert.deepEqual(catalog.tools.filter(tool => tool.kind === 'form').map(tool => tool.form), ['reminder', 'research', 'memory']);
    assert.ok(catalog.tools.every(tool => tool.title && tool.description && typeof tool.category === 'string'));
    catalog.tools[0].title = 'mutated';
    assert.equal(getToolbox().tools[0].title, '今日重点');
    pass('eight independent tools are registered; callers cannot mutate the catalog');
  }
  {
    const directory = root('empty');
    for (const tool of getToolbox().tools.filter(tool => tool.kind === 'query')) {
      const result = query(directory, tool.id);
      assert.equal(result.toolId, tool.id);
      assert.equal(result.title, tool.title);
      assert.equal(result.generatedAt, now.toISOString());
      assert.match(result.body, /数据快照：/);
      assert.match(result.body, /北京时间/);
      assert.ok(result.actions.every(action => typeof action.label === 'string' && /^\/(?!\/)/.test(action.path)));
    }
    assert.deepEqual(fs.readdirSync(directory), []);
    errorStatus(() => executeToolbox(directory, 'unknown', {}), 404);
    for (const id of ['new-reminder', 'new-research', 'remember']) errorStatus(() => executeToolbox(directory, id, {}), 422);
    for (const input of [null, [], 'ls', { command: 'anything' }, { prompt: 'anything' }, { cwd: 'anything' }, { now: now.toISOString() }]) errorStatus(() => executeToolbox(directory, 'today', input), 400);
    errorStatus(() => executeToolbox(directory, 'today', {}, { now: 'invalid' }), 400);
    pass('empty state is explicit, read-only, timestamped; unknown/form/parameter execution is rejected');
  }
  {
    const directory = root('today');
    item(directory, '明天才到期', '2026-12-16T00:00:00+08:00');
    item(directory, '今天最后一刻', '2026-12-15T23:59:59.999+08:00');
    item(directory, '暂停不列入', '2026-12-14T09:00:00+08:00', { status: 'paused' });
    item(directory, '完成不列入', '2026-12-14T08:00:00+08:00', { status: 'done' });
    item(directory, '今天上午', '2026-12-15T09:00:00+08:00');
    item(directory, '昨天已逾期', '2026-12-14T23:59:00+08:00', { kind: 'reminder' });
    const result = query(directory, 'today');
    assert.ok(result.body.indexOf('昨天已逾期') < result.body.indexOf('今天上午'));
    assert.ok(result.body.indexOf('今天上午') < result.body.indexOf('今天最后一刻'));
    for (const excluded of ['明天才到期', '暂停不列入', '完成不列入']) assert.ok(!result.body.includes(excluded));
    assert.match(result.body, /已逾期/);
    const boundary = query(directory, 'today', new Date('2026-12-15T16:00:00Z'));
    assert.ok(boundary.body.includes('明天才到期'), 'Shanghai date rolls over at UTC 16:00');
    pass('today uses Shanghai end-of-day, includes overdue work, excludes inactive work, and sorts by due time');
  }
  {
    const directory = root('attention');
    item(directory, '过期提醒', '2026-12-14T11:00:00+08:00', { kind: 'reminder' });
    const broken = item(directory, '未来但异常', '2026-12-16T11:00:00+08:00');
    item(directory, '未来正常', '2026-12-16T12:00:00+08:00');
    const paused = item(directory, '暂停且异常', '2026-12-14T12:00:00+08:00', { status: 'paused' });
    updatePersonalState(directory, state => { for (const entry of state.commitments) if ([broken.id, paused.id].includes(entry.id)) entry.lastError = '连接尚未恢复'; });
    run(directory, 'old-needs-user', 'needs_user', '2026-12-10T01:00:00Z');
    for (let index = 0; index < 12; index++) run(directory, `success-${index}`, 'success', now.toISOString());
    for (const [id, status] of [['current-needs-user', 'needs_user'], ['current-failed', 'failed'], ['current-blocked', 'blocked']]) run(directory, id, status, now.toISOString());
    const result = query(directory, 'attention');
    for (const expected of ['过期提醒', '未来但异常', '连接尚未恢复']) assert.ok(result.body.includes(expected));
    for (const excluded of ['未来正常', '暂停且异常', markdownText('old-needs-user')]) assert.ok(!result.body.includes(excluded));
    for (const id of ['current-needs-user', 'current-failed', 'current-blocked']) assert.ok(result.actions.some(action => action.path === `/batch/runs/${id}`));
    assert.ok(result.body.includes('最近 12 条'));
    pass('attention combines active errors/overdue items with only recent actionable BH run states');
  }
  {
    const directory = root('results');
    inbox(directory, [
      { kind: 'research', title: '较旧整理', body: '旧结果', createdAt: '2026-12-14T01:00:00Z' },
      { kind: 'research', title: '最新整理', body: '有来源的整理结果', createdAt: '2026-12-15T01:00:00Z' },
      { kind: 'reminder', title: '提醒不是成果', body: '请喝水', createdAt: '2026-12-15T02:00:00Z' },
    ]);
    run(directory, 'completed-record', 'completed', '2026-12-14T01:00:00Z');
    run(directory, 'verified-record', 'verified', '2026-12-15T01:00:00Z');
    run(directory, 'running-record', 'running', now.toISOString(), { finishedAt: null });
    run(directory, 'missing-record', 'completed', now.toISOString());
    fs.rmSync(path.join(directory, 'control/batch/runs/missing-record.json'));
    run(directory, 'stale-success', 'success', now.toISOString());
    const changedFile = path.join(directory, 'control/batch/runs/stale-success.json');
    const changedRecord = JSON.parse(fs.readFileSync(changedFile, 'utf8'));
    changedRecord.status = 'failed';
    fs.writeFileSync(changedFile, JSON.stringify(changedRecord));
    const indexFile = path.join(directory, 'control/batch/runs-index.json');
    const index = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
    index.runs.unshift({ id: '../../outside', jobName: '不安全编号', status: 'success', startedAt: now.toISOString() });
    fs.writeFileSync(indexFile, JSON.stringify(index));
    const result = query(directory, 'results');
    assert.ok(result.body.indexOf('最新整理') < result.body.indexOf('较旧整理'));
    assert.ok(!result.body.includes('提醒不是成果'));
    assert.ok(!result.body.includes(markdownText('running-record')));
    assert.ok(!result.body.includes(markdownText('missing-record')));
    assert.ok(!result.body.includes(markdownText('stale-success')), 'full record overrides a stale index status');
    assert.ok(!result.body.includes('不安全编号'));
    assert.deepEqual(result.actions.filter(action => action.path.startsWith('/batch/runs/')).map(action => action.path), ['/batch/runs/verified-record', '/batch/runs/completed-record']);
    for (const action of result.actions.filter(action => action.path.startsWith('/batch/runs/'))) assert.ok(readRun(directory, action.path.split('/').at(-1)));
    assert.match(result.body, /不代表用户工作目标已经验收/);
    pass('results excludes reminders and unfinished runs, sorts newest first, and never links absent or unsafe run IDs');
  }
  {
    const directory = root('summary');
    const start = new Date(now.getTime() - 7 * 86400000).toISOString();
    inbox(directory, [
      { kind: 'research', title: '七天边界包含', body: '边界回报', createdAt: start },
      { kind: 'evening', title: '当前回顾', body: '当前回报', createdAt: now.toISOString() },
      { kind: 'research', title: '七天之外排除', body: '旧回报', createdAt: new Date(Date.parse(start) - 1).toISOString() },
      { kind: 'research', title: '未来排除', body: '未来回报', createdAt: new Date(now.getTime() + 1).toISOString() },
      { kind: 'reminder', title: '已经提醒', body: '提醒正文', createdAt: now.toISOString() },
    ]);
    item(directory, '仍进行中', '2026-12-16T10:00:00+08:00');
    const doneResearch = item(directory, '状态完成的整理', now.toISOString(), { status: 'done' });
    const doneReminder = item(directory, '投递完的提醒', now.toISOString(), { status: 'done', kind: 'reminder' });
    updatePersonalState(directory, state => { for (const entry of state.commitments) if ([doneResearch.id, doneReminder.id].includes(entry.id)) entry.updatedAt = now.toISOString(); });
    run(directory, 'week-completed', 'completed', now.toISOString());
    run(directory, 'week-failed', 'failed', start);
    run(directory, 'too-old-run', 'completed', new Date(Date.parse(start) - 1).toISOString());
    run(directory, 'future-run', 'completed', new Date(now.getTime() + 1).toISOString());
    const result = query(directory, 'work-summary');
    assert.match(result.body, /工作小结草稿/);
    assert.match(result.body, /个人整理\/研究\/回顾回报：2 条/);
    assert.match(result.body, /已投递的提醒记录：1 条/);
    assert.match(result.body, /期间更新且当前为完成状态的个人事项：2 件/);
    assert.match(result.body, /BH 执行记录：2 条，其中完成\/已验收 1 条、需处理\/失败\/受阻\/未完成 1 条/);
    assert.match(result.body, /当前仍进行中的个人事项：1 件/);
    assert.match(result.body, /最近 168 小时/);
    assert.match(result.body, /来源：个人委托、主动消息/);
    for (const excluded of ['七天之外排除', '未来排除', markdownText('too-old-run'), markdownText('future-run')]) assert.ok(!result.body.includes(excluded));
    pass('seven-day draft uses a bounded real-record window and distinguishes reminders, reports, and task states');
  }
  {
    const directory = root('maintenance-scope');
    const batch = path.join(directory, 'control/batch');
    fs.mkdirSync(batch, { recursive: true });
    fs.writeFileSync(path.join(batch, 'jobs.yaml'), 'jobs_version: 1\njobs:\n  - id: job-base-record\n    name: 底座通知\n    scope: base\n    kind: prompt\n');
    run(directory, 'base-record', 'completed', now.toISOString());
    run(directory, 'maintenance-record', 'completed', now.toISOString(), { type: 'system-maintenance' });
    run(directory, 'user-record', 'completed', now.toISOString());
    for (const id of ['results', 'work-summary']) {
      const result = query(directory, id);
      assert.ok(result.body.includes(markdownText('user-record')));
      assert.ok(!result.body.includes(markdownText('base-record')));
      assert.ok(!result.body.includes(markdownText('maintenance-record')));
    }
    assert.match(query(directory, 'work-summary').body, /BH 执行记录：1 条/);
    assert.match(query(directory, 'workspace-status').body, /已完成：3 条/);
    pass('personal results and summaries exclude identified maintenance while workspace overview remains complete');
  }
  {
    const directory = root('workspace');
    const batch = path.join(directory, 'control/batch');
    fs.mkdirSync(batch, { recursive: true });
    fs.writeFileSync(path.join(batch, 'jobs.yaml'), 'jobs_version: 1\njobs:\n  - id: job-a\n    name: 已启用\n    enabled: true\n    kind: prompt\n  - id: job-b\n    name: 已关闭\n    enabled: false\n    kind: prompt\n');
    run(directory, 'a', 'success', now.toISOString());
    run(directory, 'b', 'failed', now.toISOString());
    const before = tree(directory);
    const oldFetch = globalThis.fetch;
    globalThis.fetch = () => { throw new Error('toolbox must not call a model or remote service'); };
    try { for (const tool of getToolbox().tools.filter(tool => tool.kind === 'query')) query(directory, tool.id); }
    finally { globalThis.fetch = oldFetch; }
    assert.deepEqual(tree(directory), before);
    const result = query(directory, 'workspace-status');
    assert.match(result.body, /当前配置 2 项任务，已启用 1 项，已关闭 1 项/);
    assert.match(result.body, /已完成：1 条/);
    assert.match(result.body, /失败：1 条/);
    assert.match(result.body, /这是存储快照/);
    pass('workspace reuses real BH records; every query preserves all fixture bytes and makes no network calls');
  }
  {
    const directory = root('injection');
    const attack = '<img src=x onerror=alert(1)> [打开](javascript:alert(1)) https://evil.invalid www.evil.invalid a@evil.invalid\n# injected **bold** `code`';
    inbox(directory, [{ kind: 'research', title: attack, body: attack, createdAt: now.toISOString() }]);
    const errorItem = item(directory, attack, '2026-12-14T10:00:00+08:00');
    updatePersonalState(directory, state => { state.commitments.find(entry => entry.id === errorItem.id).lastError = attack; });
    for (const id of ['results', 'today', 'attention', 'work-summary']) {
      const body = query(directory, id).body;
      for (const raw of ['<img', '[打开]', '(javascript:', 'https://evil', 'www.evil', 'a@evil', '\n# injected', '**bold**', '`code`']) assert.ok(!body.includes(raw), `${id}: ${raw}`);
      assert.ok(body.includes('&#60;img'));
    }
    assert.equal(markdownText('plain 中文'), 'plain 中文');
    assert.ok(!markdownText(attack).includes('\n'));
    pass('dynamic content cannot create raw HTML, Markdown formatting, or automatic external links');
  }
  {
    const directory = root('corruption');
    fs.mkdirSync(personalDir(directory), { recursive: true });
    const file = path.join(personalDir(directory), 'state.json');
    fs.writeFileSync(file, '{broken');
    errorStatus(() => query(directory, 'today'), 503);
    assert.equal(fs.readFileSync(file, 'utf8'), '{broken');
    pass('corrupted personal state stays intact and cannot become a misleading empty success');
  }
  {
    const directory = root('http');
    server = http.createServer((req, res) => {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      handlePersonalRoute(directory, req, res, pathname).then(handled => { if (!handled) { res.writeHead(404); res.end(); } }).catch(error => { res.writeHead(500); res.end(String(error)); });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const prefix = `${origin}/api/v1/agent/personal/toolbox`;
    const post = (id, body = '{}', headers = {}) => fetch(`${prefix}/${id}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
    const catalog = await fetch(prefix);
    assert.equal(catalog.status, 200);
    assert.equal(catalog.headers.get('cache-control'), 'no-store');
    assert.equal((await catalog.json()).tools.length, 8);
    const response = await post('today');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).toolId, 'today');
    for (const [id, body, status] of [['unknown', '{}', 404], ['new-reminder', '{}', 422], ['today', '[]', 400], ['today', '{"command":"run"}', 400], ['today', '{bad', 400], ['today', JSON.stringify({ text: 'x'.repeat(41000) }), 413]]) assert.equal((await post(id, body)).status, status);
    assert.equal((await post('today', '{}', { 'content-type': 'text/plain' })).status, 415);
    assert.equal((await post('today', '{}', { origin: 'https://unrelated.invalid' })).status, 403);
    assert.equal((await fetch(prefix, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
    errorStatus(() => checkPersonalRequest({ socket: { remoteAddress: '192.0.2.1' }, headers: { host: '127.0.0.1' } }), 403);
    assert.deepEqual(fs.readdirSync(directory), []);
    await new Promise(resolve => server.close(resolve)); server = null;
    pass('real HTTP routes preserve localhost/origin/JSON protections and return the agreed status codes');
  }
  console.log(`\n${checks} toolbox groups passed.`);
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  const resolved = path.resolve(base);
  const temp = path.resolve(os.tmpdir());
  if (path.dirname(resolved) !== temp || !path.basename(resolved).startsWith('bh-toolbox-')) throw new Error('Refusing to remove an unexpected fixture directory');
  fs.rmSync(resolved, { recursive: true, force: true });
}
