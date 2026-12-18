// Read-only proposal bridge. No filesystem discovery, backend requests or workflow execution.
import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'

// The shared model uses browser storage when present. The CLI only sees bundled definitions.
Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true })
await import('../../engine.js')
await import('../../model.js')
await import('../../assistant-edit.js')

const maxBytes = 2 * 1024 * 1024
const ensure = (condition, message) => {
  if (!condition) throw new Error(message)
}
const builtins = Flow.templates().filter((t) => t.builtin)
function base(t) {
  return {
    id: t.id,
    version: t.version,
    sha256: createHash('sha256').update(JSON.stringify(t)).digest('hex'),
  }
}
function json(text) {
  ensure(Buffer.byteLength(text) <= maxBytes, 'JSON 超过 2 MiB')
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('无法解析 JSON，请检查格式与命令行引号')
  }
}
function source(input) {
  const builtin = builtins.find((t) => t.id === input)
  if (builtin) return builtin
  ensure(
    /\.json$/i.test(input) && !/^[\\/]{2}|^[a-z]+:\/\//i.test(input),
    '需要内置模板 ID 或明确指定的本地 .json 模板文件',
  )
  const stat = statSync(input, { throwIfNoEntry: false })
  ensure(stat?.isFile() && stat.size <= maxBytes, '需要存在的本地模板文件，不超过 2 MiB')
  const t = json(readFileSync(input, 'utf8'))
  ensure(
    typeof t?.id === 'string' && t.id.trim() && typeof t.version === 'string' && t.version.trim(),
    '模板缺少 ID 或版本',
  )
  const errors = Engine.validate(t)
  ensure(!errors.length, errors.join('。'))
  return t
}
function main([command, input, arg, ...more]) {
  ensure(!more.length, '参数过多，请使用引号包住完整请求')
  switch (command) {
    case 'catalog':
    case 'list':
      ensure(input === undefined, '此命令不需要模板参数')
      return {
        templates: builtins.map((t) => ({
          ...base(t),
          name: t.name,
          description: t.desc,
          nodes: Engine.nodes(t).length,
        })),
        ...(command === 'catalog' ? { nodes: Flow.catalog() } : {}),
      }
    case 'inspect':
      ensure(input && arg === undefined, '用法 inspect <模板>')
      return { template: source(input) }
    case 'propose': {
      ensure(input && arg, '用法 propose <模板> <中文请求>')
      const t = source(input)
      const { ops, changes, template, trial } = FlowEdit.propose(t, arg)
      const pending = Engine.nodes(trial.template).filter(
        (n) => !['pending', 'done', 'skipped'].includes(n.status),
      )
      return {
        base: base(t),
        ops,
        changes,
        template,
        trial: {
          simulated: true,
          status: trial.status,
          waiting: pending.map(({ id, status, reason }) => ({ id, status, reason })),
        },
      }
    }
    case 'check': {
      ensure(input && arg, '用法 check <模板> <JSON 或 - 从标准输入读取>')
      const t = source(input),
        current = base(t)
      const patch = json(arg === '-' ? readFileSync(0, 'utf8') : arg)
      const verifiedBase = !Array.isArray(patch)
      if (verifiedBase)
        ensure(
          Object.keys(current).every((k) => patch?.base?.[k] === current[k]),
          '模板 ID、版本或内容已变化，请重新检查并生成补丁',
        )
      const ops = verifiedBase ? patch.ops : patch
      const template = FlowEdit.applyPatch(t, ops)
      return { base: current, verifiedBase, ops, template }
    }
    default:
      throw new Error('支持 list、catalog、inspect、propose、check')
  }
}
try {
  const result = main(process.argv.slice(2))
  if (result.template && !result.base) result.base = base(result.template)
  process.stdout.write(JSON.stringify({ ok: true, ...result }) + '\n')
} catch (error) {
  process.stdout.write(
    JSON.stringify({ ok: false, error: error.code ? '无法读取指定的本地输入' : error.message }) + '\n',
  )
  process.exitCode = 1
}
