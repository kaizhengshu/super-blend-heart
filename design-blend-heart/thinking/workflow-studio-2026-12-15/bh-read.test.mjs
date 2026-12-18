import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { createReader } from './bh-read.mjs'

// Hermetic fixtures only. The preview never invokes this suite against a running BH.
const root = resolve('fixture-workspace')
const consoleURL = 'http://127.0.0.1:8787/api/v1/'
const health = { ok: true, root, service: 'bh-console-api', opencode: { ok: true, managed: true } }
const jobsPath = 'batch/jobs?includeBase=true'
const runsPath = 'batch/runs?view=all&summaryOnly=true'
const topicsPath = 'pack/topics?limit=200'
const path = '文档/a.md'
const contentPath = (kind, rel = path) =>
  'pack/topics/t1/files/content?' + new URLSearchParams({ root: kind, path: rel })
const leaf = { label: 'a.md', path, isDir: false, ext: '.md', size: 12, absolutePath: '/home/private' }
const fileIndex = {
  ok: true,
  taskId: 't1',
  packId: 'spec',
  topicRoot: { abs: '/home/private' },
  topicTree: [{ isDir: true, children: [leaf] }],
  outputTree: [leaf],
}
const fileRecord = {
  ok: true,
  root: 'output',
  path,
  size: 12,
  content: '正文',
  absolutePath: '/home/private',
}
const templates = [
  {
    id: 't',
    name: '个人定义',
    source: 'personal',
    version: 2,
    file: '/home/private',
    nodes: [{ id: 'n1', name: '设计', prompt: '检查方案', env: 'PRIVATE' }],
  },
]
const defaults = {
  health,
  [jobsPath]: {
    jobs: [
      { id: 'j1', enabled: false, scope: 'user', prompt: 'PRIVATE', credentials: 'PRIVATE' },
      { id: 'j2', managedBy: 'base' },
      { id: 'j3', sourceTemplateId: 'bh-pull-base-notifications' },
    ],
  },
  [runsPath]: { runs: [{ id: 'r1', jobId: 'j1', status: 'failed', logPath: 'PRIVATE' }], total: 123 },
  [topicsPath]: {
    topics: [{ id: 't1', title: '说明', dir: '/home/private', packId: 'spec', contractOk: true }],
  },
  'agentic-workflow/missions': { missions: [{ id: 'm1', title: '任务一', nodesTotal: 1, tokens: 5 }] },
  'agentic-workflow/templates': { templates },
  'batch/jobs/j1': {
    id: 'j1',
    prompt: '说明 password=PRIVATE 文档 https://example.invalid/',
    token: 'PRIVATE',
  },
  'batch/runs/r1': {
    run: { id: 'r1', attempt: 2, sessionId: 'ses_PRIVATE', message: '状态' },
    logTail: 'PRIVATE',
    deliveryContent: '<script>PRIVATE</script>',
  },
  'pack/topics/t1': { id: 't1', packId: 'spec', contract: { credential: 'PRIVATE' } },
  'agentic-workflow/missions/m1': {
    state: {
      id: 'm1',
      memory: { data: 'PRIVATE' },
      jobIds: { build: 'j1' },
      nodes: { build: { status: 'done', name: '构建', audit: ['PRIVATE'], prompt: '检查构建' } },
    },
  },
  'pack/topics/t1/files': fileIndex,
  [contentPath('output')]: fileRecord,
  [contentPath('topic')]: { ...fileRecord, root: 'topic', content: '题目内同名文件' },
}
function fixture(overrides = {}) {
  const calls = []
  const data = { ...defaults, ...overrides }
  const fetchImpl = async (url, options) => {
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'error')
    assert.ok(url.startsWith(consoleURL))
    const route = url.slice(consoleURL.length)
    calls.push(route)
    const body = data[route]
    if (body instanceof Response) return body
    if (body instanceof Error) throw body
    if (typeof body === 'number') return Response.json({ error: 'PRIVATE' }, { status: body })
    if (typeof body === 'string') return new Response(body, { headers: { 'content-type': 'text/html' } })
    if (!body) throw Error('unexpected route')
    return Response.json(body)
  }
  return { reader: createReader({ root, consoleURL, fetchImpl }), calls, data }
}
const clean = (x) =>
  assert.doesNotMatch(JSON.stringify(x), /PRIVATE|\/home\/private|absolutePath|logTail|deliveryContent/)

test('read-only snapshot projects actual totals, base scope, enriched topic IDs and summaries only', async () => {
  const { reader, calls } = fixture()
  const snapshot = await reader.snapshot()
  assert.equal(calls[0], 'health')
  assert.equal(calls.length, 6)
  assert.equal(snapshot.readOnly, true)
  assert.equal(snapshot.connected, true)
  assert.equal(snapshot.workspace, 'fixture-workspace')
  assert.equal(snapshot.capabilities.superagent, true)
  assert.equal(snapshot.capabilities.managed, true)
  const { jobs, runs, topics, templates, missions } = snapshot.sections
  assert.deepEqual(
    jobs.items.map((x) => x.scope),
    ['user', 'base', 'base'],
  )
  assert.equal(jobs.items[0].enabled, false)
  assert.equal('prompt' in jobs.items[0], false)
  assert.equal(runs.items.length, 1)
  assert.equal(runs.total, 123)
  assert.equal(topics.items[0].packId, 'spec')
  assert.equal(templates.items[0].nodesCount, 1)
  assert.equal(missions.items[0].tokens, 5)
  clean(snapshot)
})

test('a failed health check or a different workspace stops every dependent read', async () => {
  for (const h of [{ ok: false, root }, { ok: true, root: root + '-other' }, new Error('PRIVATE')]) {
    const { reader, calls } = fixture({ health: h })
    const snapshot = await reader.snapshot()
    assert.equal(snapshot.connected, false)
    assert.ok(Object.values(snapshot.sections).every((s) => !s.available && s.reason))
    clean(snapshot)
    await assert.rejects(reader.detail('job', 'j1'))
    await assert.rejects(reader.files('t1'))
    await assert.rejects(reader.file('t1', path))
    assert.deepEqual(calls, Array(4).fill('health'))
  }
  assert.throws(() => createReader({ root, consoleURL: 'https://example.invalid/api/v1/' }), /本机/)
})

test('404, local authorization, bad schema and HTML are distinct from an empty successful result', async () => {
  const { reader } = fixture({
    'agentic-workflow/missions': 404,
    'agentic-workflow/templates': '<html>PRIVATE</html>',
    [jobsPath]: 403,
    [runsPath]: { items: [] },
    [topicsPath]: { topics: [], total: 0 },
  })
  const s = await reader.snapshot()
  assert.equal(s.connected, true)
  assert.equal(s.sections.missions.state, 'disabled')
  assert.match(s.sections.missions.reason, /404/)
  assert.equal(s.sections.templates.available, false)
  assert.equal(s.capabilities.superagent, false)
  assert.match(s.sections.jobs.reason, /拒绝/)
  assert.equal(s.sections.runs.state, 'unavailable')
  assert.equal(s.sections.topics.state, 'ready')
  assert.equal(s.sections.topics.total, 0)
  clean(s)
})

test('explicit details retain node states and bindings, omit raw log, session ID, secrets and paths', async () => {
  const { reader, data } = fixture()
  const job = await reader.detail('jobs', 'j1')
  const run = await reader.detail('run', 'r1')
  const topic = await reader.detail('topic', 't1')
  const mission = await reader.detail('missions', 'm1')
  const tpl = await reader.detail('template', 't')
  assert.match(job.prompt, /说明.*https:\/\/example\.invalid/)
  assert.equal(run.hasSession, true)
  assert.equal(run.attempt, 2)
  assert.equal(tpl.nodes[0].prompt, '检查方案')
  assert.equal(mission.nodes[0].status, 'done')
  assert.equal(mission.nodes[0].jobId, 'j1')
  assert.equal(mission.nodesDone, 1)
  clean({ job, run, topic, mission, tpl })
  data['batch/runs/r1'] = { run: { id: 'other' } }
  await assert.rejects(reader.detail('runs', 'r1'), /编号/)
})

test('paths stay relative, indexed in the selected tree and rechecked on every read', async () => {
  const { reader, calls, data } = fixture()
  for (const candidate of [
    '/etc/test',
    '.',
    '..',
    './note.md',
    'dir/.',
    'dir/..',
    'dir/%2e%2e/note.md',
    'dir/%252e%252e/note.md',
    '../x',
    'a/../x',
    'a/./x',
    'a//x',
    'x%2f..',
    'a/.. /x',
    'Z:/note',
    '\\\\server\\folder',
    'a\\..\\x',
    'a/.env',
    'a/.git/config',
    null,
  ]) {
    await assert.rejects(reader.file('t1', candidate), /路径无效/)
  }
  await assert.rejects(reader.file('t1', path, 'other'))
  await assert.rejects(reader.detail('topic', '../t'))
  await assert.rejects(reader.detail('other', 'j1'))
  assert.equal(calls.length, 0)
  const listing = await reader.files('t1')
  assert.equal(listing.total, 2)
  assert.equal(listing.items[0].relativePath, path)
  assert.equal(listing.items[0].root, 'output')
  clean(listing)
  const file = await reader.file('t1', path, 'output')
  assert.equal(file.content, '正文')
  clean(file)
  assert.equal(listing.items[1].root, 'topic')
  assert.equal(listing.items[1].relativePath, path)
  assert.equal((await reader.file('t1', path)).content, '题目内同名文件')
  data['pack/topics/t1/files'] = { ...fileIndex, outputTree: [] }
  await assert.rejects(reader.file('t1', path, 'output'), /索引/)
  assert.equal(calls.at(-1), 'pack/topics/t1/files')
  data['pack/topics/t1/files'] = { ...fileIndex, taskId: 't2' }
  await assert.rejects(reader.files('t1'), /格式/)
})

test('reject missing, oversized, binary or changed content and redact explicit credentials', async () => {
  const { reader, data } = fixture()
  for (const patch of [
    { binary: true },
    { content: 'binary\0text' },
    { size: -2 },
    { path: 'other.md' },
    { root: 'topic' },
    { size: 1048577 },
    { content: '汉'.repeat(350000) },
  ]) {
    data[contentPath('output')] = { ...fileRecord, ...patch }
    await assert.rejects(reader.file('t1', path, 'output'))
  }
  data[contentPath('output')] = { ...fileRecord, content: 'Bearer PRIVATE\n/home/private' }
  const body = await reader.file('t1', path, 'output')
  assert.equal(body.redacted, true)
  clean(body)
  data['pack/topics/t1/files'] = { ...fileIndex, outputTree: [{ ...leaf, missing: true }] }
  await assert.rejects(reader.file('t1', path, 'output'), /索引/)
})

test('index excludes invalid paths and only deduplicates within the same root', async () => {
  const { reader } = fixture({
    'pack/topics/t1/files': {
      ...fileIndex,
      outputTree: [leaf, leaf, { ...leaf, path: '../not-indexed.md' }, { ...leaf, path: 'child/./note.md' }],
    },
  })
  const result = await reader.files('t1')
  assert.deepEqual(
    result.items.map((x) => [x.root, x.path]),
    [
      ['output', path],
      ['topic', path],
    ],
  )
})

test('preserves edges, configuration defaults, day zero and multiple windows with no extra fields', async () => {
  const inherited = { from: '20:00', to: '08:00', days: [0, 1, 5] }
  const multi = [{ from: '10:00', to: '11:30', days: [0], secret: 'PRIVATE' }, '20:00-08:00']
  const { reader, data } = fixture({
    'agentic-workflow/templates': {
      templates: [
        {
          id: 't',
          defaults: { timeWindow: inherited },
          nodes: [
            { id: 'a' },
            { id: 'b', timeWindow: ['12:00', '13:00'] },
            { id: 'join', depends: ['a', 'b'], window: multi },
          ],
        },
      ],
    },
    'agentic-workflow/missions/m1': {
      state: { id: 'm1', nodes: [{ id: 'a', window: '每天 20:00–08:00（北京时间）', status: 'running' }] },
    },
  })
  const t = await reader.detail('templates', 't')
  assert.deepEqual(t.nodes[0].timeWindow, inherited)
  assert.match(t.nodes[0].windowLabel, /周日一五 20:00–08:00/)
  assert.deepEqual(t.nodes[1].window, ['12:00', '13:00'])
  assert.deepEqual(t.nodes[2].depends, ['a', 'b'])
  assert.equal(t.nodes[2].window[0].from, '10:00')
  assert.match(t.nodes[2].windowLabel, /20:00-08:00/)
  clean(t)
  const m = await reader.detail('missions', 'm1')
  assert.equal(m.nodes[0].windowLabel, '每天 20:00–08:00（北京时间）')
  data['agentic-workflow/missions/m1'].state.nodes[0].depends = { secret: 'PRIVATE' }
  await assert.rejects(reader.detail('missions', 'm1'), /依赖格式/)
})

test('a clipped quoted credential cannot leak, summaries stay bounded, file content stays readable', async () => {
  const { reader, data } = fixture()
  data['batch/jobs/j1'] = { id: 'j1', prompt: '说明 token="abc ' + 'PRIVATE '.repeat(900) + '"' }
  const job = await reader.detail('job', 'j1')
  clean(job)
  assert.ok(job.prompt.length <= 4000 && job.brief.length <= 1200)
  data[contentPath('topic')] = {
    ...fileRecord,
    root: 'topic',
    content: [
      '说明',
      'https://person:PRIVATE@example.invalid/project',
      'C:\\Users\\A B\\PRIVATE\\p.md',
      'api_key="PRIVATE VALUE"',
      'Authorization: Bearer PRIVATE',
      '{"password":"PRIVATE VALUE"}',
    ].join('\n'),
  }
  const file = await reader.file('t1', path)
  clean(file)
  assert.equal(file.redacted, true)
  assert.match(file.content, /说明/)
  assert.match(file.content, /example\.invalid\/project/)
})

test('malformed or excessive upstream payloads stop at the affected section without echoing raw errors', async () => {
  const { reader } = fixture({
    [jobsPath]: new Response('{"PRIVATE"', { headers: { 'Content-Type': 'application/json' } }),
    [runsPath]: new Response('{}', {
      headers: { 'Content-Type': 'application/json', 'Content-Length': '100000000' },
    }),
    [topicsPath]: Response.json({ topics: [], ok: false, reason: 'PRIVATE' }),
    'agentic-workflow/templates': Response.json({ templates: [], padding: 'a'.repeat(8 * 1024 * 1024) }),
  })
  const snapshot = await reader.snapshot()
  assert.equal(snapshot.sections.missions.available, true)
  assert.match(snapshot.sections.jobs.reason, /完整/)
  assert.match(snapshot.sections.runs.reason, /过大/)
  assert.match(snapshot.sections.templates.reason, /过大/)
  assert.equal(snapshot.sections.topics.available, false)
  clean(snapshot)
})
