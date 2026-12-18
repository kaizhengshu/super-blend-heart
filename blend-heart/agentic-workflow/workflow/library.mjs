import {trialEvidence} from './trial-evidence.mjs'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { readJson, id, ensure, digest, saveJson } from './data.mjs'
import { allNodes, definition, pick } from './definition.mjs'
import { createRun, transition } from './domain/index.mjs'

// A reference follows published execution content. Wiring and task policy belong to the template.
const owned = ['kind', 'packId', 'scriptId', 'prompt', 'expected', 'acceptance', 'materials']
const editable = ['prompt', 'expected', 'acceptance']

export function openLibrary(dir) {
  const entries = new Map()
  const issues = []
  if (dir && existsSync(dir))
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue
      try {
        const file = join(dir, entry.name),
          raw = readJson(file)
        const node = definition(raw)
        ensure(entry.name === id(node.id) + '.json', '名称和标识不一致')
        ensure(
          /^[1-9]\d*$/.test(node.version) && Number.isSafeInteger(Number(node.version)),
          '缺少发布版本',
        )
        const release = pick(raw, ['version', 'releasedAt', 'restore'])
        const history = raw.history || []
        ensure(Array.isArray(history) && history.every((n) => n?.version), '公共节点发布历史无效')
        entries.set(node.id, { file, node, history, release })
      } catch (error) {
        issues.push(entry.name + ' · ' + error.message)
      }
    }
  function resolve(raw) {
    ensure(raw && typeof raw === 'object', '公共节点引用无效')
    if (!raw.ref) return definition(raw)
    const source = entries.get(raw.ref)?.node
    ensure(source, '缺少公共节点 ' + raw.ref)
    const wiring = { ...raw }
    for (const key of owned) delete wiring[key]
    return definition({
      ...wiring,
      name: raw.name || source.name,
      ...pick(source, owned),
      version: source.version,
    })
  }
  // References are stored sparsely. A user edit to execution text detaches before saving.
  function detachEdited(node) {
    if (!node.ref) return node
    const current = resolve(node)
    ensure(!node.version || current.version === node.version, '公共节点版本已变化，请重新核对', 409)
    const comparable = (record, key) => (key === 'materials' ? record.materials || [] : record[key])
    const changed = owned.some(
      (key) =>
        node[key] !== undefined &&
        digest([comparable(current, key)]) !== digest([comparable(node, key)]),
    )
    if (changed) {
      const { ref, version, ...local } = { ...current, ...node }
      return local
    }
    const sparse = { ...node }
    for (const k of [...owned, 'version']) delete sparse[k]
    return sparse
  }
  const publicNodes = [...entries.values()].map(({ node, history, release }) => ({
    ...node,
    versions: history.map((v) => v.version),
    releases: [release, ...history.map((v) => pick(v, ['version', 'releasedAt', 'restore']))],
  }))
  return { entries, issues, resolve, detachEdited, publicNodes }
}

// Exercise the real receipt gates without dispatching a job or calling a model.
function probe(candidate) {
  const results = []
  const add = (name, ok) => results.push({ name, ok: !!ok })
  add(
    '执行指令、预期产物与验收条件齐全',
    editable.every((k) => candidate[k]?.trim()),
  )
  const n = { ...pick(candidate, owned), id: 'check', name: candidate.name }
  const ctx = { now: '2026-01-01T00:00:00.000Z', checks: {} }
  const base = createRun({
    id: 'candidate',
    template: { steps: [{ nodes: [n] }] },
    inputs: { requirement: '隔离验证' },
    now: ctx.now,
  })
  const started = transition(base, { type: 'tick' }, ctx)
  const { binding } = started.nodes.check
  const receipt = {
    binding,
    outcome: 'pass',
    summary: '验证样本',
    ...trialEvidence(n),
  }
  const test = (patch) =>
    transition(started, { type: 'receipt', nodeId: 'check', receipt: { ...receipt, ...patch } }, ctx)
      .nodes.check
  let accepted = started
  // A Matt task must deliver all phases. Each phase has its own binding.
  for (let phase = 0; phase < 3; phase++) {
    const current = accepted.nodes.check
    if (current.status !== 'running') break
    accepted = transition(
      accepted,
      { type: 'receipt', nodeId: 'check', receipt: { ...receipt, binding: current.binding } },
      ctx,
    )
    if (accepted.nodes.check.status !== 'pending') break
    accepted = transition(accepted, { type: 'tick' }, ctx)
  }
  add('有效报告能通过本次检查', accepted.nodes.check.status === 'done')
  add('缺少证据时阻止放行', test({ artifacts: [] }).status === 'failed')
  add('旧尝试无法替代新回执', test({ binding: { ...binding, attempt: 0 } }).status === 'running')
  add('待回答问题阻止放行', test({ openQuestion: '待确认' }).status === 'failed')
  return results
}

export function releaseTools({ dir, list, canPublish }) {
  function evaluate(input) {
    const entry = openLibrary(dir).entries.get(id(input?.id, '公共节点标识'))
    ensure(entry, '未找到指定公共节点', 404)
    const { node, history } = entry
    ensure(!input.restore || !input.patch, '请选择发布修改或恢复历史版本中的一种')
    if (input.patch)
      ensure(
        Object.keys(input.patch).every((key) => editable.includes(key)),
        '公共节点暂不支持修改此字段',
      )
    const change = input.restore ? history.find((n) => n.version === input.restore) : input.patch
    ensure(change && typeof change === 'object', '请提供候选版本')
    const candidate = definition({
      ...node,
      ...pick(change, editable),
      version: String(Number(node.version) + 1),
    })
    const tests = probe(candidate)
    tests.unshift({
      name: '候选内容与当前版本不同',
      ok: editable.some((key) => candidate[key] !== node[key]),
    })
    const affected = list()
      .templates.filter((t) => allNodes(t).some((n) => n.ref === node.id))
      .map((t) => pick(t, ['source', 'id', 'name', 'digest']))
    const token = digest({ node, candidate, affected, tests, restore: input.restore })
    const report = { candidate, tests, affected, token, passed: tests.every((t) => t.ok) }
    return { entry, report }
  }
  return {
    check: (input) => evaluate(input).report,
    publish(input) {
      ensure(canPublish === true, '当前环境没有公共节点发布权限', 403)
      const { entry, report } = evaluate(input)
      ensure(report.passed, '请先修正未通过的验证')
      ensure(report.token === input.token, '候选内容或引用范围已变化，请重新验证', 409)
      const release = {
        version: report.candidate.version,
        releasedAt: new Date().toISOString(),
        ...(input.restore && { restore: input.restore }),
      }
      saveJson(entry.file, {
        ...report.candidate,
        ...release,
        history: [{ ...entry.node, ...entry.release }, ...entry.history],
      })
      return { ...report, release }
    },
  }
}
