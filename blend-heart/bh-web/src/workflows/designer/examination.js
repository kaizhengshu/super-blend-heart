import {handoffLabel} from '../shared/handoffSettings.js'
import { structureIssue, kinds } from './editing.js'
import {artifactKey,artifactPath,artifactScope} from '../../../../agentic-workflow/workflow/domain/artifact-protocol.mjs'

export function draftProblem(draft, catalog) {
  if (!draft.name.trim()) return { message: '请填写模板名称。' }
  if (!draft.steps.length) return { message: '请先添加步骤，或用流程助手起草。' }
  const issue = structureIssue(draft.steps)
  if (issue) return { message: issue }
  const exists = (list, id) => list?.some((item) => item.id === id)
  for (const [i, step] of draft.steps.entries())
    for (const n of step.nodes) {
      const at = (message) => ({
        id: n.id,
        message: '第 ' + (i + 1) + ' 步 · ' + (n.name || '未命名节点') + '，' + message,
      })
      if (!kinds[n.kind]) return at('当前不支持这个节点类型。')
      if (!n.name?.trim()) return at('请填写节点名称。')
      if (
        n.ref &&
        !catalog.publicNodes?.some(
          (base) => base.id === n.ref && String(base.version) === String(n.version),
        )
      )
        return at('公共节点已更新或不可用，请重新核对。')
      if (n.kind === 'pack' && !exists(catalog.packs, n.packId)) return at('请选择可用的研发 Pack。')
      if (n.kind === 'script' && !exists(catalog.scripts, n.scriptId)) return at('请选择已登记的脚本。')
      if(n.artifactOutputs?.length) {
        if(n.sharedFiles?.length)return at('请先清空旧版交接文件清单。')
        const keys=new Set()
        const stages=n.kind==='pack'?catalog.packs?.find(x=>x.id===n.packId)?.stages||[]:[]
        for(const slot of n.artifactOutputs){
          if(!artifactKey(slot.key)||keys.has(slot.key))return at('交接标识无效或重复；请用英文字母开头，例如 design.spec。')
          keys.add(slot.key)
          if(slot.kind==='manifest'&&(n.kind!=='pack'||!slot.relativePath?.endsWith('.json')||
              !artifactScope(slot.scope)||
              (slot.maxFiles!==undefined&&(!Number.isInteger(slot.maxFiles)||slot.maxFiles<1||slot.maxFiles>12))))
            return at('动态文件组需填写 JSON 清单、允许交接的目录及 1–12 的文件上限。')
          if(!artifactPath(slot.relativePath)||slot.kind==='report'&&slot.relativePath.includes('/'))
            return at('请填写「'+handoffLabel(slot)+'」的准确文本文件路径或回执文件名。')
          if(stages.length?!stages.includes(slot.phase):slot.phase!==undefined)
            return at('请为「'+handoffLabel(slot)+'」选择有效的产出阶段。')
        }
      }
      if(n.inputRefs?.some(ref=>ref.type==='artifact')) {
        if(n.inputRefs.some(ref=>ref.type!=='artifact'))return at('不能混用标准交接和旧版输入。')
        const available=draft.steps.slice(0,i).flatMap(s=>s.nodes)
        for(const ref of n.inputRefs){
          const from=available.find(x=>x.id===ref.nodeId&&!x.repairOnly)
          if(!from?.artifactOutputs?.some(x=>x.key===ref.key&&(!ref.kind||x.kind===ref.kind)))
            return at('上游交接「'+ref.key+'」已失效，请重新选择。')
        }
      }
      if (['prompt', 'pack'].includes(n.kind) && !n.prompt?.trim()) return at('请填写节点指令。')
      if (n.designGate && !catalog.capabilities?.designGate)
        return at('当前不支持详细设计后暂停，请关闭此项后再试。')
      if (n.systemId && !exists(catalog.systems, n.systemId)) return at('请选择当前可用的业务系统。')
      if (n.skillPaths?.some(id=>!exists(catalog.nodeSkills||[],id))) return at('请更新不可用的技能。')
      if (n.requires?.some((id) => !exists(catalog.checks, id))) return at('请更新不可用的环境检查项。')
      if (
        n.window &&
        (!/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(n.window) || n.window.slice(0, 5) === n.window.slice(-5))
      )
        return at('请设置不同的开始和结束时间。')
    }
}

export function checkedDraft({ checks, trialToken, proposal } = {}) {
  if (!Array.isArray(checks) || !checks.length) throw Error('没有收到完整校验结果，请重试。')
  const passed = checks.every((item) => item.ok === true)
  const token = proposal?.trialToken || trialToken
  if (passed && (!token || (proposal && (!proposal.id || !proposal.baseDigest))))
    throw Error('没有收到校验凭证，请重新校验。')
  return { checks, passed, trialToken: token, proposal }
}

export function savePayload(body, trial) {
  if (!trial?.passed || !trial.trialToken) throw Error('请先通过模板校验。')
  return {
    ...body,
    trialToken: trial.trialToken,
    ...(trial.proposal ? { proposal: trial.proposal } : {}),
  }
}

export function publishable(report, allowed) {
  return Boolean(
    allowed &&
      report?.passed === true &&
      report.candidate?.version &&
      report.token &&
      Array.isArray(report.affected) &&
      report.tests?.length &&
      report.tests.every((item) => item.ok === true),
  )
}
