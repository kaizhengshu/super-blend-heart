import { checkedFile, confirm, digest, expect, outputFile, readInput } from './client.mjs'

function baseline(input){
  if(input.baseDigest==null)return {}
  expect(input.template?.source==='personal','公司模板仅可另存为个人副本，不能覆盖原版')
  const baseId=input.kind==='proposal'?input.baseId:input.template.id
  expect(typeof baseId==='string'&&baseId,'请保留原个人模板 ID')
  return {baseId,baseDigest:digest(input.baseDigest)}
}

function validate(result){
  expect(result.template?.steps?.length&&Array.isArray(result.checks)&&result.checks.length,
    '未收到完整的模板和检查结果，请保留原草稿')
}

export async function propose(client,options){
  const save=outputFile(options)
  const input=readInput(options)
  const update=baseline(input)
  const {instruction,template=null}=input
  expect(typeof instruction==='string'&&instruction.trim(),'请提供具体的模板修改要求')
  const result=await client.request('/templates/propose',{template,instruction},180000)
  validate(result)
  expect(Array.isArray(result.changes)&&result.proposal?.id&&result.proposal.baseDigest&&result.proposal.trialToken,
    '提案缺少差异或凭证，请保留原草稿')
  save({...result,...update,kind:'proposal',origin:client.origin})
  return result
}

export async function trial(client,options){
  const save=outputFile(options)
  const input=readInput(options)
  const draft=input.kind?checkedFile(client,input,'proposal'):input
  const update=baseline(draft)
  const proposal=draft.proposal
  expect(!proposal||input.kind==='proposal','请使用提案原件，或仅提供已修改的草稿重新校验')
  expect(draft.template?.steps?.length,'请提供要试跑的模板 template')
  const result=await client.request('/templates/validate',{template:draft.template})
  validate(result)
  expect(!proposal||result.trialToken===proposal.trialToken,'提案版本发生变化，请重新核对')
  expect(result.trialToken&&result.checks.every(item=>item.ok===true),
    '试跑未通过，请核对 '+result.checks.filter(item=>!item.ok).map(item=>item.name).join('、'))
  const plan={...result,...update,...(proposal&&{proposal})}
  save({...plan,kind:'trial',origin:client.origin})
  return plan
}

export async function applyTemplate(client,options){
  const {template,baseId,baseDigest,trialToken,proposal}=checkedFile(client,readInput(options),'trial')
  confirm(options,trialToken)
  // Validation returns a normalized draft id. Only the reviewed personal revision may be updated.
  const draft=baseDigest?{...template,id:baseId,source:'personal'}:template
  const result=await client.request('/templates',{template:draft,baseDigest,trialToken,proposal})
  expect(result.template?.id&&result.template.source==='personal','未收到个人模板保存凭证，请重新读取目录核实')
  return result
}
