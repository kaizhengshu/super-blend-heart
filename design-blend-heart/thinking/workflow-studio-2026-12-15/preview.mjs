// Optional local preview. Real sends require an explicit confirmation in the UI.
import http from 'node:http'
import { readFileSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { deliver } from './delivery.mjs'
import { createReader } from './bh-read.mjs'
import { fileURLToPath } from 'node:url'
const v4 = process.argv.includes('--v4')
const port = v4 ? 18877 : 18876,
  host = '127.0.0.1',
  origin = 'http://' + host + ':' + port
const consoleURL = 'http://127.0.0.1:8787/api/v1/'
const root = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../blend-heart',
)
const bhReader = createReader({ consoleURL, root })
function asset(path) {
  if (path === '/')
    return [v4 ? 'studio-v4.html' : 'studio-v3.html', 'text/html']
  if (v4 && /^\/v4\/[a-zA-Z0-9_-]+\.(css|js)$/.test(path))
    return [
      path.slice(1),
      path.endsWith('.css') ? 'text/css' : 'text/javascript',
    ]
}
async function jsonBody(req, limit) {
  const chunks = []
  let size = 0
  for await (const buf of req) {
    if ((size += buf.length) > limit) throw Error('请求内容过长')
    chunks.push(buf)
  }
  // A UTF-8 character can cross a network chunk boundary.
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw Error('请求格式错误')
  }
}
const receipts = new Map()
const tickets = new Map()
const same = (a, b) =>
  typeof a === 'string' && resolve(a).toLowerCase() === resolve(b).toLowerCase()
async function read(url, timeout = 25000) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeout),
    redirect: 'error',
  }).catch(() => {
    throw Error(
      '读取 ' +
        new URL(url).pathname.split('/').slice(0, 4).join('/') +
        ' 超时或服务不可用',
    )
  })
  if (!res.ok)
    throw Error('服务返回 ' + res.status + '，请检查控制台或会话是否可用。')
  return res.json()
}
async function capabilities() {
  const health = await read(consoleURL + 'health', 6000).catch(() => null)
  const connected = Boolean(health?.ok && same(health.root, root))
  const managed = Boolean(
    connected &&
      health.opencode?.managed &&
      health.opencode.ok &&
      /^http:\/\/127\.0\.0\.1:\d+$/.test(health.opencode.url),
  )
  const [templates, missions] = connected
    ? await Promise.all(
        ['agentic-workflow/templates', 'agentic-workflow/missions'].map((path) =>
          read(consoleURL + path, 6000).catch(() => null),
        ),
      )
    : [null, null]
  const superagent =
    connected &&
    Array.isArray(templates?.templates) &&
    Array.isArray(missions?.missions)
  return {
    console: connected,
    managed,
    superagent,
    templates: superagent ? templates.templates.length : 0,
    missions: superagent ? missions.missions.length : 0,
  }
}
async function health() {
  const h = await read(consoleURL + 'health')
  if (
    !same(h.root, root) ||
    !h.opencode?.managed ||
    !h.opencode.ok ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(h.opencode.url)
  )
    throw Error('当前工作区的托管 OpenCode 不可用')
  return h.opencode.url
}
async function getRun(id) {
  const { run } = await read(
    consoleURL + 'batch/runs/' + encodeURIComponent(id),
  )
  if (run?.id !== id || !/^ses_[a-zA-Z0-9_-]+$/.test(run.sessionId || ''))
    return
  return run
}
async function list() {
  await health()
  for (const [k, v] of tickets) if (v.until < Date.now()) tickets.delete(k)
  const { runs } = await read(consoleURL + 'batch/runs')
  const rows = [],
    recent = runs.slice(0, 30)
  let unavailable = 0
  async function summarize(x) {
    const run = await getRun(x.id).catch(() => {
      unavailable++
      return null
    })
    if (!run) return
    const key = randomUUID()
    tickets.set(key, {
      id: run.id,
      sid: run.sessionId,
      attempt: run.attempt || 1,
      until: Date.now() + 600000,
    })
    return {
      key,
      name: x.jobName || x.jobId,
      run: x.id,
      attempt: run.attempt || 1,
      session: run.sessionId,
    }
  }
  // Bound the load on the local console and preserve server ordering.
  for (let i = 0; i < recent.length; i += 4) {
    const batch = await Promise.all(recent.slice(i, i + 4).map(summarize))
    rows.push(...batch.filter(Boolean))
  }
  return { rows, unavailable }
}
async function check(key, terminal = true) {
  const v = tickets.get(key)
  if (!v || v.until < Date.now()) throw Error('请刷新本机运行列表。')
  const url = await health(),
    run = await getRun(v.id)
  if (run?.sessionId !== v.sid || (run.attempt || 1) !== v.attempt)
    throw Error('执行记录已变更，请刷新。')
  const info = await read(
    url +
      '/session/' +
      encodeURIComponent(v.sid) +
      '?directory=' +
      encodeURIComponent(root),
  )
  if (info.id !== v.sid || !same(info.directory, root))
    throw Error('会话与当前工作区不匹配，已取消操作。')
  const exe = [
    process.env.ProgramFiles,
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs'),
  ]
    .filter(Boolean)
    .map((x) => join(x, 'Git', 'git-bash.exe'))
    .find(existsSync)
  if (terminal && !exe) throw Error('未找到 Git Bash')
  return { exe, url, sid: v.sid }
}
async function launch(key) {
  const { exe, url, sid } = await check(key)
  const child = spawn(
    exe,
    [
      '--cd=' + root,
      '-c',
      'exec opencode attach "$BH_PREVIEW_URL" --dir "$PWD" --session "$BH_PREVIEW_SESSION"',
    ],
    {
      cwd: root,
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, BH_PREVIEW_URL: url, BH_PREVIEW_SESSION: sid },
    },
  )
  await new Promise((ok, fail) => {
    child.once('error', fail)
    child.once('spawn', ok)
  })
  child.unref()
  return { ok: true }
}
if (process.argv.includes('--check')) {
  const { rows } = await list()
  let confirmed = 0,
    failed = ''
  for (const row of rows.slice(0, 3)) {
    try {
      await check(row.key)
      confirmed++
    } catch (e) {
      failed = e.message
    }
  }
  console.log({ mapped: rows.length, confirmed, failed })
  if (!confirmed) process.exitCode = 1
} else {
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    if (
      req.headers.host !== host + ':' + port ||
      (req.headers.origin && req.headers.origin !== origin)
    ) {
      res.writeHead(403)
      return res.end('{}')
    }
    try {
      const requestURL = new URL(req.url, origin)
      const file = req.method === 'GET' && asset(requestURL.pathname)
      if (file) {
        const url = new URL(file[0], import.meta.url)
        if (!existsSync(url)) {
          res.writeHead(404)
          return res.end('{}')
        }
        res.setHeader('Content-Type', file[1] + '; charset=utf-8')
        return res.end(readFileSync(url))
      }
      // Fixed read endpoints only. No generic proxy, writes, model calls or dynamic upstream URL.
      if (
        v4 &&
        req.method === 'GET' &&
        requestURL.pathname.startsWith('/api/bh/')
      ) {
        const q = requestURL.searchParams
        let data
        switch (requestURL.pathname) {
          case '/api/bh/snapshot':
            data = await bhReader.snapshot()
            break
          case '/api/bh/detail':
            data = await bhReader.detail(q.get('kind'), q.get('id'))
            break
          case '/api/bh/files':
            data = await bhReader.files(q.get('topic'))
            break
          case '/api/bh/file':
            data = await bhReader.file(
              q.get('topic'),
              q.get('path'),
              q.get('root'),
            )
            break
          default:
            res.writeHead(404)
            return res.end('{}')
        }
        return res.end(JSON.stringify(data))
      }
      if (
        req.method === 'POST' &&
        req.url === '/api/send' &&
        req.headers.origin === origin &&
        req.headers['x-bh-preview'] === 'local'
      ) {
        if (process.argv.includes('--verify-only'))
          throw Error('测试模式禁止发送')
        const { key, body, requestId } = await jsonBody(req, 8192)
        if (
          typeof body !== 'string' ||
          !body.trim() ||
          body.length > 1200 ||
          typeof requestId !== 'string' ||
          !/^[a-f0-9-]{36}$/i.test(requestId)
        )
          throw Error('消息或请求编号无效')
        for (const [id, item] of receipts)
          if (item.until < Date.now()) receipts.delete(id)
        const id = key + ':' + requestId
        if (!receipts.has(id))
          receipts.set(id, {
            until: Date.now() + 600000,
            result: check(key, false).then((target) => deliver(target, body)),
          })
        return res.end(JSON.stringify(await receipts.get(id).result))
      }
      if (req.method === 'GET' && req.url === '/api/local-runs')
        return res.end(JSON.stringify(await list()))
      if (v4 && req.method === 'GET' && req.url === '/api/capabilities')
        return res.end(JSON.stringify(await capabilities()))
      if (
        req.method === 'POST' &&
        req.url === '/api/open' &&
        req.headers.origin === origin &&
        req.headers['x-bh-preview'] === 'local'
      ) {
        const { key } = await jsonBody(req, 256)
        if (process.argv.includes('--verify-only')) {
          await check(key)
          return res.end(
            JSON.stringify({
              ok: false,
              error: '核对通过，测试模式不启动终端。',
            }),
          )
        }
        return res.end(JSON.stringify(await launch(key)))
      }
      res.writeHead(404)
      res.end('{}')
    } catch (e) {
      res.writeHead(400)
      res.end(JSON.stringify({ error: e.message }))
    }
  })
  server.listen(port, host, () => {
    console.log('BH preview ' + origin + '  Ctrl+C to stop')
    if (process.argv.includes('--verify-only'))
      setTimeout(() => server.close(), 35000).unref()
    else if (process.argv.includes('--browser'))
      spawn('explorer.exe', [origin], { stdio: 'ignore' }).unref()
  })
}
