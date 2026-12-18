// Read-only projection of the local BH console. No filesystem access or model/session commands.
import { basename, resolve, isAbsolute } from 'node:path'

const maxFile = 1024 * 1024
// Files may expand up to sixfold in JSON (escaped control characters).
const maxResponse = 8 * maxFile
const sections = {
  missions: 'agentic-workflow/missions',
  templates: 'agentic-workflow/templates',
  jobs: 'batch/jobs?includeBase=true',
  // The console caps this query at 100 in the last seven days, independent of page/limit.
  runs: 'batch/runs?view=all&summaryOnly=true',
  topics: 'pack/topics?limit=200',
}
const dict = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const number = (v) => (Number.isFinite(v) && v >= 0 ? v : 0)
const validId = (v) =>
  typeof v === 'string' &&
  /^[\p{L}\p{N}_\[\]（）【】、， .-]{1,200}$/u.test(v) &&
  v.trim() === v &&
  !v.startsWith('.') &&
  !v.endsWith('.') &&
  !v.includes('..')
const validPath = (v) =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= 2048 &&
  !/[\\:<>"|?*\x00-\x1f\x7f]|%[a-f0-9]{2}/i.test(v) &&
  v
    .split('/')
    .every(
      (s) =>
        s &&
        s !== '.' &&
        s !== '..' &&
        s.trim() === s &&
        !s.endsWith('.') &&
        !/^(?:\.git|\.ssh|\.aws|\.opencode|\.env(?:\..*)?|id_(?:rsa|ed25519)|(?:auth|credentials|secrets)\.(?:json|ya?ml))$/i.test(
          s,
        ),
    )
function check(ok, message = 'BH 返回的数据格式不匹配') {
  if (!ok) throw new Error(message)
}
function ref(id) {
  check(validId(id), '无效的记录编号')
  return encodeURIComponent(id)
}
const flatNodes = (nodes) => {
  if (Array.isArray(nodes)) return nodes
  if (dict(nodes))
    return Object.entries(nodes).map(([id, n]) => {
      check(dict(n) && (!n.id || n.id === id), '节点记录与编号不匹配')
      return { ...n, id }
    })
  return []
}
// Only visible, selected strings are projected. Never serialize health, contract, log or job objects.
function redact(value) {
  return value
    .replace(/(https?:\/\/)[^/\s@"']+@/gi, '$1[已隐藏]@')
    .replace(/\b(bearer|basic)[ \t]+[A-Za-z0-9_+=./-]+/gi, '$1 [已隐藏]')
    .replace(
      /(["']?(?:password|passwd|api[_-]?key|token|secret|authorization|cookie)["']?[ \t]*[:=][ \t]*)(?:"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?|[^\s,;&]+)/gi,
      '$1[已隐藏]',
    )
    .replace(
      /(?:\b[a-z]:[\\/]|\\\\|file:\/\/\/|\/(?:Users|home|var|etc|tmp|root|opt)\/)[^"'\r\n<>，。；|]*/gi,
      '[本机路径]',
    )
}
function text(value, max = 220) {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const raw = String(value)
  const clean = redact(raw.slice(0, max + 64))
  if (clean.length <= max && raw.length <= max + 64) return clean
  return clean.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '') + '…'
}
const values = (xs) =>
  Array.isArray(xs)
    ? xs
        .slice(0, 80)
        .map((s) => text(s))
        .filter(Boolean)
    : []
function jobScope(j) {
  if (j.scope === 'base' || j.managedBy === 'base' || j.baseProtection === true) return 'base'
  if (j.scope === 'user' || j.managedBy === 'user') return 'user'
  return j.sourceTemplateId === 'bh-pull-base-notifications' ? 'base' : 'user'
}
function summary(kind, x) {
  check(dict(x) && validId(x.id))
  const id = x.id
  switch (kind) {
    case 'jobs':
      return {
        id,
        name: text(x.name),
        kind: text(x.kind),
        enabled: x.enabled !== false,
        schedule: text(x.schedule),
        scope: jobScope(x),
        topicId: text(x.topicId),
        packId: text(x.packId),
        uiStatus: text(x.uiStatus),
      }
    case 'runs':
      return {
        id,
        jobId: text(x.jobId),
        jobName: text(x.jobName),
        topicId: text(x.topicId),
        status: text(x.status),
        startedAt: text(x.startedAt),
        finishedAt: text(x.finishedAt),
      }
    case 'topics':
      return {
        id,
        title: text(x.title),
        packId: text(x.packId),
        packLabel: text(x.packLabel),
        systemIds: values(x.systemIds),
        summary: text(x.summary, 1200),
        next: text(x.next, 1200),
        updated: text(x.updated || x.mtime),
        contractOk: x.contractOk === true,
        contractMissing: x.contractMissing === true,
        contractErrors: values(x.contractErrors),
        progressLabel: text(x.progressLabel),
      }
    case 'missions':
      return {
        id,
        title: text(x.title || x.plan?.title || id),
        status: text(x.status),
        clockMin: number(x.clockMin),
        tokens: number(x.tokens),
        nodesDone: number(x.nodesDone),
        nodesTotal: number(x.nodesTotal ?? flatNodes(x.nodes).length),
      }
    case 'templates':
      return {
        id,
        name: text(x.name || id),
        description: text(x.description, 500),
        source: text(x.source),
        version: text(x.version),
        nodesCount: flatNodes(x.nodes).length,
      }
  }
}
// Templates expose {from,to,days}, while mission snapshots may supply only a label.
// Keep multiple windows structured so the view never infers rules by parsing a label.
function windowValue(value, depth = 0) {
  if (value == null || typeof value === 'string') return text(value)
  if (Array.isArray(value)) {
    check(depth < 2 && value.length <= 80, '节点时间窗格式不匹配')
    return value.map((v) => windowValue(v, depth + 1))
  }
  check(dict(value) && typeof value.from === 'string' && typeof value.to === 'string', '节点时间窗格式不匹配')
  const win = { from: text(value.from, 16), to: text(value.to, 16) }
  if (value.days != null) {
    check(
      Array.isArray(value.days) &&
        value.days.length <= 7 &&
        value.days.every((x) => /^[0-6]$/.test(String(x))),
      '节点时间窗的星期不正确',
    )
    win.days = value.days.map(Number)
  }
  return win
}
function windowLabel(win) {
  if (typeof win === 'string') return win
  if (Array.isArray(win)) return win.map(windowLabel).join('、')
  const days = win.days?.length ? '周' + win.days.map((d) => '日一二三四五六'[d]).join('') : '每天'
  return days + ' ' + win.from + '–' + win.to + '（北京时间）'
}
function nodeDTO(n, jobIds, fallback) {
  check(dict(n) && validId(n.id))
  const depends = n.depends ?? []
  check(Array.isArray(depends) && depends.every(validId), '节点依赖格式不匹配')
  const timeWindow = windowValue(n.timeWindow ?? n.window ?? fallback)
  const display = n.window == null ? timeWindow : windowValue(n.window)
  return {
    id: n.id,
    name: text(n.name || n.id),
    kind: text(n.kind),
    status: text(n.status),
    pack: text(n.pack || n.packId),
    attempt: number(n.attempt),
    progress: number(n.progress),
    depends: [...depends],
    timeWindow,
    window: dict(display) ? windowLabel(display) : display,
    windowLabel: windowLabel(display),
    configRev: number(n.configRev),
    jobId: text(n.jobId || jobIds?.[n.id]),
    prompt: text(n.prompt, 4000),
    acceptance: values(n.acceptance),
    skippedReason: text(n.skippedReason),
  }
}
const unavailable = (reason, state = 'unavailable') => ({
  available: false,
  state,
  reason,
  total: 0,
  items: [],
})
async function boundedJSON(res) {
  const mime = res.headers?.get('content-type')
  if (mime && !/^application\/json(?:[;\s]|$)/i.test(mime)) {
    await res.body?.cancel?.().catch(() => {})
    throw new Error('BH 返回的数据格式不匹配')
  }
  const tooLarge = 'BH 响应过大，请缩小查询范围'
  if (Number(res.headers?.get('content-length')) > maxResponse) {
    await res.body?.cancel?.().catch(() => {})
    throw new Error(tooLarge)
  }
  let body
  try {
    if (res.body?.[Symbol.asyncIterator]) {
      const chunks = []
      let size = 0
      for await (const bytes of res.body) {
        size += bytes.byteLength
        if (size > maxResponse) throw new RangeError(tooLarge)
        chunks.push(bytes)
      }
      body = JSON.parse(Buffer.concat(chunks, size).toString('utf8'))
    } else body = await res.json()
  } catch (err) {
    if (err instanceof RangeError && err.message === tooLarge) throw err
    throw new Error('BH 未返回完整的 JSON 数据')
  }
  check(dict(body) && body.ok !== false)
  return body
}

export function createReader({ consoleURL, root, fetchImpl = fetch }) {
  const api = new URL(consoleURL)
  check(
    api.protocol === 'http:' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(api.hostname) &&
      !api.username &&
      !api.password &&
      !api.search &&
      !api.hash &&
      /^\/api\/v1\/?$/.test(api.pathname),
    '仅支持本机 BH 控制台',
  )
  check(typeof root === 'string' && isAbsolute(root), '缺少工作区配置')
  const base = api.href.replace(/\/?$/, '/')
  const workspace = basename(resolve(root))
  const canonical = (s) => (process.platform === 'win32' ? resolve(s).toLowerCase() : resolve(s))
  async function get(route) {
    let res
    try {
      res = await fetchImpl(base + route, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(12000),
        headers: { Accept: 'application/json' },
      })
    } catch {
      throw new Error('本机 BH 请求超时或无法连接')
    }
    check(res && typeof res.ok === 'boolean')
    if (!res.ok) {
      await res.body?.cancel?.().catch(() => {})
      const message =
        res.status === 401 || res.status === 403 ? '本机 BH 拒绝读取' : '本机 BH 返回 HTTP ' + res.status
      throw Object.assign(new Error(message), { status: res.status })
    }
    return boundedJSON(res)
  }
  async function health() {
    const h = await get('health')
    check(h.ok === true && (!h.service || h.service === 'bh-console-api'), '本机 BH 尚未就绪')
    check(
      typeof h.root === 'string' && isAbsolute(h.root) && canonical(h.root) === canonical(root),
      '本机 BH 工作区与当前预览不匹配，已停止读取',
    )
    return h
  }
  async function section(kind) {
    try {
      const body = await get(sections[kind])
      check(Array.isArray(body[kind]))
      const items = body[kind].map((x) => summary(kind, x))
      const total = Number.isSafeInteger(body.total) ? Math.max(body.total, items.length) : items.length
      return { available: true, state: 'ready', reason: '', total, items }
    } catch (error) {
      if (error.status === 404 && ['missions', 'templates'].includes(kind))
        return unavailable('编排接口未启用或当前版本未提供（HTTP 404）', 'disabled')
      return unavailable(error.message)
    }
  }
  async function snapshot() {
    let h, reason
    try {
      h = await health()
    } catch (err) {
      reason = err.message
    }
    const keys = Object.keys(sections)
    const rows = await Promise.all(keys.map((k) => (h ? section(k) : unavailable(reason))))
    const data = Object.fromEntries(rows.map((r, i) => [keys[i], r]))
    const capabilities = {
      console: !!h,
      managed: !!(h?.opencode?.ok && h.opencode.managed && !h.batch?.stub),
      superagent: data.missions.available && data.templates.available,
      ...Object.fromEntries(keys.map((k) => [k, data[k].available])),
    }
    return {
      checkedAt: new Date().toISOString(),
      connected: !!h,
      workspace,
      readOnly: true,
      capabilities,
      sections: data,
    }
  }

  async function detail(kind, id) {
    const list = String(kind).replace(/s?$/, 's')
    check(Object.hasOwn(sections, list), '未知的记录类型')
    const encoded = ref(id)
    await health()
    const path = sections[list].split('?')[0]
    let x
    if (list === 'templates') {
      // BH offers a template collection only. Appending an ID also returns the collection.
      const body = await get(path)
      check(Array.isArray(body.templates))
      x = body.templates.find((t) => t?.id === id)
    } else {
      const response = await get(path + '/' + encoded)
      x = list === 'runs' ? response.run : list === 'missions' ? response.state : response
    }
    check(x && x.id === id, '记录不存在或编号已变化')
    const data = summary(list, x)
    if (list === 'templates' || list === 'missions') {
      check(Array.isArray(x.nodes) || dict(x.nodes))
      data.nodes = flatNodes(x.nodes).map((n) =>
        nodeDTO(n, x.jobIds, x.defaults?.timeWindow ?? x.defaultWindow),
      )
      if (list === 'missions') {
        data.entryJobId = text(x.entryJobId)
        data.nodesDone = data.nodes.filter((n) =>
          ['done', 'skipped_manual', 'skipped_stuck'].includes(n.status),
        ).length
      }
    }
    if (list === 'runs')
      Object.assign(data, {
        attempt: number(x.attempt),
        hasSession: /^ses_[a-zA-Z0-9_-]+$/.test(x.sessionId || ''),
        trigger: text(x.trigger),
        kind: text(x.kind),
        packId: text(x.packId),
      })
    data.prompt = text(x.prompt, 4000)
    data.brief = text(x.brief || x.description || x.summary || x.message || x.error || x.prompt, 1200)
    return data
  }
  async function indexFiles(topicId, onlyRoot) {
    const route = 'pack/topics/' + ref(topicId) + '/files'
    await health()
    const body = await get(route)
    check(
      body.ok === true &&
        body.taskId === topicId &&
        Array.isArray(body.topicTree) &&
        Array.isArray(body.outputTree),
    )
    const items = new Map()
    function walk(entries, root, depth = 0) {
      check(depth < 32 && Array.isArray(entries))
      for (const x of entries) {
        check(dict(x))
        if (x.isDir) walk(x.children, root, depth + 1)
        else if (validPath(x.path) && !items.has(root + ':' + x.path)) {
          items.set(root + ':' + x.path, {
            root,
            relativePath: x.path,
            path: x.path,
            name: x.path.split('/').at(-1),
            ext: text(x.ext, 24),
            size: number(x.size),
            misplaced: x.misplaced === true,
            missing: x.missing === true,
          })
        }
      }
    }
    // Identical relative paths can point to different objects in each authorized root.
    if (onlyRoot !== 'topic') walk(body.outputTree, 'output')
    if (onlyRoot !== 'output') walk(body.topicTree, 'topic')
    return { taskId: topicId, packId: text(body.packId), total: items.size, items: [...items.values()] }
  }
  async function file(topicId, relativePath, rootKind = 'topic') {
    check(['output', 'topic'].includes(rootKind) && validPath(relativePath), '文件路径无效')
    const index = await indexFiles(topicId, rootKind)
    const row = index.items.find((x) => x.path === relativePath && x.root === rootKind)
    check(row && !row.missing, '文件已不在当前开题索引中，请刷新')
    check(row.size <= maxFile, '文件超过 1 MiB，无法预览')
    const query = new URLSearchParams({ root: rootKind, path: relativePath })
    let body
    try {
      body = await get('pack/topics/' + ref(topicId) + '/files/content?' + query)
    } catch (err) {
      if (err.status === 404) throw new Error('文件不可读，可能已移除或超出 BH 预览上限')
      throw err
    }
    check(body.ok === true && body.path === relativePath && body.root === rootKind, '文件引用已变化')
    check(
      !body.binary && typeof body.content === 'string' && !body.content.includes('\0'),
      '当前仅支持预览文本文件',
    )
    check(body.size == null || (Number.isSafeInteger(body.size) && body.size >= 0))
    check(
      number(body.size) <= maxFile && Buffer.byteLength(body.content, 'utf8') <= maxFile,
      '文件超过 1 MiB，无法预览',
    )
    const content = redact(body.content)
    check(Buffer.byteLength(content, 'utf8') <= maxFile, '脱敏后正文超过 1 MiB，无法预览')
    return {
      ...row,
      size: number(body.size ?? row.size),
      content,
      redacted: content !== body.content,
      modifiedAt: text(body.modifiedAtIso || body.modifiedAt),
    }
  }
  return Object.freeze({ snapshot, detail, files: (topicId) => indexFiles(topicId), file })
}
