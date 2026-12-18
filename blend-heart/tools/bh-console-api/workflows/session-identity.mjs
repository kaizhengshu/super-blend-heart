// Never derive a real session identity from a workflow title. That title is
// only a suggestion on session creation. Use an exact OpenCode read to publish it.
const sessionIdPattern=/^ses_[A-Za-z0-9_-]{1,120}$/
const privateText=/(?:https?:\/\/[^\s]*:[^\s]*@|\b(?:bearer\s+[A-Za-z0-9._-]{12,}|(?:sk|ghp|github_pat)[-_][A-Za-z0-9_-]{16,})|\b(?:api[_-]?key|access[_-]?token|password|secret)\s*[=:]\s*[^\s]+)/i
const control=/[\x00-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/u

function label(value,fallback,limit){
 if(typeof value!=='string'||privateText.test(value))return fallback
 const clean=value.normalize('NFC').replace(/[\x00-\x1f\x7f-\x9f\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,' ').replace(/\s+/gu,' ').trim()
 return [...clean].slice(0,limit).join('')||fallback
}

export function workflowSessionTitle({run,node,state,binding}){
 const workflow=label(run.title,label(run.template?.name,'编排实例',33),33)
 const task=label(node.name,'执行节点',28)
 const suffix=/^wf-[a-f0-9]{32}$/.test(run.id)?run.id.slice(-10):''
 const phase=binding?.phase||state.phase
 const phaseLabels={design:'设计',implement:'实现',test:'测试'}
 const stage=label(node.packProfile?.details?.[phase]?.label||phaseLabels[phase],'',10)
 const attempt=Number.isSafeInteger(binding?.attempt)&&binding.attempt>0?binding.attempt:state.attempt
 return [ 'BH'+(suffix?' '+suffix:''),workflow,task,Number.isSafeInteger(attempt)&&attempt>0?'第 '+attempt+' 次':'',stage ].filter(Boolean).join(' · ')
}

export function verifiedSessionIdentity(id,row,now=new Date().toISOString()){
 if(!sessionIdPattern.test(id)||row?.id!==id)return null
 const value=row.title
 // The display name must match OpenCode byte-for-byte; unsafe strings are
 // omitted instead of being rewritten and mistakenly called the native title.
 const title=typeof value==='string'&&value.trim()&&value.length<=350&&!control.test(value)&&!privateText.test(value)?value:null
 return {id,verifiedAt:now,...title&&{title}}
}
