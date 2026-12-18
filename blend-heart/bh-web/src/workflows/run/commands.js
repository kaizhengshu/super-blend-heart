export const actionNames={
 pause:'暂停派工',resume:'继续派工',stop:'终止流程',immediate:'立即执行',
 approve:'确认通过',reject:'退回修改',answer:'答复并继续',retry:'重试',verify:'确认沿用',
 recheck:'重新验收',extend:'追加一轮',select:'选择返工范围',resolve:'采用本节点结果',manualPass:'人工确认成功',reconcile:'核实并记为失败',
 change:'修改节点',rewind:'从这里重跑',reschedule:'修改时段',tick:'重新检查并尝试启动',
}
export const requiresNote=new Set(['answer','reject','resolve','manualPass','reconcile'])
export function actionTitle(type,state,paused=false){
 if(type==='answer'&&state?.receipt?.reasonCode==='evidence_pending')return paused?'保存复查说明':'复查日志证据'
 if(type==='answer'&&paused)return '保存答复'
 if(state?.review==='loop'&&type==='reject')return '返回前序步骤'
 if(state?.review==='loop'&&type==='approve')return '通过并退出循环'
 return type==='retry'&&state?.status==='unverified'?'补跑此节点':actionNames[type]
}
export function guidance(type,node,state,run){
 const prior=run.template.steps.findIndex(s=>s.nodes.some(n=>n.id===node?.id))
 const upstream=prior>0&&run.template.steps[prior].nodes.length===1?run.template.steps[prior-1].nodes.map(n=>n.name).join('、'):''
 const warnings={
  pause:'暂停后续派工，已在执行的任务仍可能继续。若要纠偏，请先核实执行现场，再修改节点或回退。',
  resume:'重新检查依赖、确认和环境条件。就绪节点将按其启动时段执行。',
  stop:'终止后不再派工，保留全部历史。已发出的任务可能仍在执行，已写入的代码、数据或发布不会自动撤销。',
  approve:'由发起人在本机确认，记录本次结论和依据。确认后将继续检查后续步骤。',
  reject:node?.kind==='human'?(upstream?'退回到「'+upstream+'」，重做时会带上你的意见。':'本次只退回这项确认，节点将标为失败。请处理后重试，上游不会自动重跑。'):'将意见交给此节点重新执行。原有记录会保留。',
  answer:state?.receipt?.reasonCode==='evidence_pending'?'填写核对说明后，使用原制品和同一次请求复查，不重新部署或请求业务接口。':'答复将交给此节点继续执行，并记录到本次流程。',
  retry:node?.kind==='human'?'重新发起本次确认。':'保留原执行记录，使用本次锁定版本再次执行。重试前请核对已有代码、数据和外部操作，避免重复。',
  verify:'核实当前需求、输入和验收条件后，沿用原有报告。沿用依据会记入交付记录。',
  recheck:'对原成果重新请求 AI 验收，不重跑节点，不消耗追加派工额度。',
  extend:'仅追加一轮，仍遵守当前返工范围、依赖和确认要求。',
  select:'勾选要重做的结果。未勾选的受影响结果需要核实，验收节点始终重跑。',
  resolve:'保留本节点的交接字段。与这些值不一致的分支将收到处理意见并重新执行。',
  manualPass:'请从本次会话复制完整产物。确认后将归档正文，继续后续审批或派工。',
  reconcile:'请先到执行现场核对任务是否已经停止以及代码、数据和外部操作。确认后将本次尝试记为失败，释放占用，后续可按状态重试。'
 }
 return warnings[type]||''
}
export const decisionName=record=>record?.via==='ai'?'AI · '+record.by:record?.by&&record.by!=='human'?record.by:'本人在本机记录'
