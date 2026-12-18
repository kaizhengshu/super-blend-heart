import {trialEvidence} from './trial-evidence.mjs'
import {resolveProposal} from './assistant/resolve.mjs'
import { digest, ensure, required, WorkflowError } from './data.mjs'
import { createRun, transition, controls } from './domain/index.mjs'
import { allNodes, pick, validateProposedTemplate, definition } from './definition.mjs'

const contents = (t) => (t ? pick(t, ['name', 'category', 'description', 'steps']) : null)

const proposalId = (baseDigest, token, source) =>
  digest([baseDigest, token, ...(source ? [source] : [])])

function nodeDigest(node) {
  // A partial draft may not yet be valid. Compare defaults only when normalization succeeds.
  try { return digest(definition(node)) }
  catch { return digest(node) }
}

function changes(base, template) {
  const prior = new Map((base?.steps || []).flatMap((s, i) => s.nodes.map((n) => [n.id, { n, i }])))
  const lines = []
  if (base?.name !== template.name) lines.push('模板名称 · ' + template.name)
  if ((base?.description || '') !== template.description) lines.push('更新模板说明')
  if ((base?.category||'')!==(template.category||'')) lines.push('调整模板分类')
  template.steps.forEach(({ nodes }, i) =>
    nodes.forEach((n) => {
      const old = prior.get(n.id)
      const label = '第 ' + (i + 1) + ' 步 · ' + n.name
      if (!old) lines.push('添加' + label)
      else {
        if (old.i !== i) lines.push('移至' + label)
        if (nodeDigest(n) !== nodeDigest(old.n)) lines.push('修改' + label)
      }
      prior.delete(n.id)
    }),
  )
  for (const { n } of prior.values()) lines.push('移除节点 · ' + n.name)
  return lines
}

// Execute the same state machine with synthetic inputs. There is no host,
// writable store or network adapter here, including for branches and gates.
function exercise(template, withRepair) {
  const nodes = allNodes(template),
    failed = new Set()
  const ctx = {
    now: '2026-01-01T00:00:00Z',
    checks: Object.fromEntries(nodes.flatMap((n) => (n.requires || []).map((k) => [k, true]))),
  }
  const inputs = { requirement: '隔离试跑', systemIds: [], manualApprovals: nodes.map((n) => n.id) }
  let run = createRun({ id: 'trial', template, inputs, now: ctx.now })
  const act = (cmd) => (run = transition(run, cmd, ctx))
  for (let i = 0; i < nodes.length * 14 + 8; i++) {
    if (run.status === 'done') return true
    act({ type: 'tick' })
    const allowed = controls(run, ctx)
    if (allowed.advance.length) act({ type: 'immediate', selected: allowed.advance })
    for (const n of nodes) {
      const s = run.nodes[n.id]
      const base = { nodeId: n.id, checked: n.checklist || [] }
      if (s.status === 'running') {
        const redo = withRepair && n.loop && !n.loop.judge && !failed.has(n.id)
        if (redo) failed.add(n.id)
        act({
          ...base,
          type: 'receipt',
          receipt: {
            binding: s.binding,
            outcome: redo ? 'reject' : 'pass',
            completed: true,
            summary: redo ? '隔离返工' : '隔离样本',
            fields: Object.fromEntries((n.agreements || []).map((k) => [k, '一致'])),
            ...trialEvidence(n, s.phase),
          },
        })
      } else if (s.decision)
        act({
          ...base,
          type: 'decision',
          key: s.decision.key,
          by: '隔离校验',
          outcome: 'pass',
          note: '结构试跑',
          selected: s.candidates,
        })
      else if (s.status === 'review') {
        if (s.review === 'limit') act({ ...base, type: 'extend' })
        else if (s.review === 'selection') act({ ...base, type: 'select', selected: s.candidates })
        else act({ ...base, type: 'approve' })
      }
    }
  }
  return run.status === 'done'
}

export function createDesigner(catalog, adapter) {
  function trial(draft) {
    const template = catalog.prepare(draft)
    const checks = [{ name: '执行能力、引用版本及节点配置可用', ok: true }]
    try {
      // Resolve stages for the dry-run copy only; saved definitions stay portable.
      const sample = structuredClone(template)
      const packs = new Map((adapter.catalog?.()?.packs || []).map(p => [p.id,p]))
      for (const n of allNodes(sample)) {
        const profile = n.kind==='pack' && packs.get(n.packId)
        if (Array.isArray(profile?.stages)) n.packProfile = { stages: profile.stages }
      }
      checks.push({ name: '样例走通顺序、并行汇合及确认', ok: exercise(sample, false) })
      if (allNodes(sample).some((n) => n.loop))
        checks.push({ name: '样例退回、限次重做与复验通过', ok: exercise(sample, true) })
    } catch (e) {
      throw new WorkflowError('隔离试跑未通过 · ' + e.message)
    }
    ensure(
      checks.every((t) => t.ok),
      '流程无法到达交付，请核对步骤和循环',
    )
    const trialToken = digest({ template: contents(template), checks })
    return { template, checks, trialToken }
  }
  async function propose(body,documents=[]) {
    ensure(adapter.propose, '当前执行器未提供 AI 模板助手', 503, 'no_assistant')
    const instruction = required(body.instruction, 8000, '给流程助手的要求')
    const base = contents(body.template)
    ensure(
      !base ||
        (Array.isArray(base.steps) &&
          base.steps.every(
            (s) => Array.isArray(s?.nodes) && s.nodes.every((n) => n && typeof n === 'object'),
          )),
      '提案基线缺少步骤',
    )
    const source = catalog.sourceOf(body.template)
    const baseDigest = digest(base)
    const {publicNodes:library,personalNodes:personal=[]}=catalog.list()
    const deadline=Date.now()+140000
    let result,provider,repair
    for(;;){
      let answer
      try{
        const reply=await adapter.propose({
          template:structuredClone(base),instruction,library,personal,repair,deadline,documents
        })
        answer=reply?.template
        provider=reply?.provider
        const template=resolveProposal(answer,base,personal,adapter)
        validateProposedTemplate(template)
        if(source) catalog.sourceOf(source)
        result=trial({...contents(template),origin:source})
        break
      }catch(error){
        // Never replay an uncertain transport or a stale edit.
        if(!adapter.repairProposals||repair||error.status!==422||error.code!=='invalid_request'||Date.now()+5000>=deadline)throw error
        const previous=JSON.stringify(answer)
        repair={error:error.message.slice(0,500),previous:previous?.length<=24000?answer:null}
      }
    }
    const proposal = {
      baseDigest,
      trialToken: result.trialToken,
      id: proposalId(baseDigest, result.trialToken, source),
      ...(source && { source }),
    }
    return { ...result, proposal, provider, ...(repair&&{repaired:true}), changes: changes(base, result.template) }
  }
  function save(body) {
    if (body.trialToken || body.proposal) {
      // The CLI assigns a reviewed draft the destination's id at commit time.
      // Its draft digest describes the output; only baseDigest identifies
      // the previously saved personal revision.
      const checked = trial(body.baseDigest != null ? contents(body.template) : body.template)
      const p = body.proposal
      if (p) {
        ensure(
          p.id === proposalId(p.baseDigest, checked.trialToken, p.source) &&
            p.trialToken === checked.trialToken,
          '提案应用后内容已变化，请重新核对',
          409,
        )
        if (p.source) {
          catalog.sourceOf(p.source)
          if (body.baseDigest == null)
            ensure(
              checked.template.origin && digest(checked.template.origin) === digest(p.source),
              '提案来源已变化，请重新核对',
              409,
            )
        }
        if (body.baseDigest != null) {
          const current = catalog.get('personal', body.template.id, body.baseDigest)
          const same = p.source
            ? p.source.source === 'personal' &&
              current.id === p.source.id &&
              current.digest === p.source.digest
            : p.baseDigest === digest(contents(current))
          ensure(same, '提案基线已变化，请重新生成', 409)
        }
      }
      if (body.trialToken) ensure(body.trialToken === checked.trialToken, '草稿已变化，请重新核对', 409)
    }
    return { template: catalog.save(body.template, body.baseDigest) }
  }
  return { trial, propose, save }
}
