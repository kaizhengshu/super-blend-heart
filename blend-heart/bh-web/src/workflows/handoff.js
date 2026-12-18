// One tab, one navigation. No chat transcript, URL parameters or persisted draft.
let pending
export async function handToWorkflow(router,input,log){
  const text=input.trim()||log.findLast(row=>row.role==='user')?.text?.trim()
  if(!text)return
  const request=pending={text}
  try{
    const failure=await router.push('/flows/templates')
    if(failure)throw Error('无法打开模板库，请稍后重试。')
  }catch(error){
    if(pending===request)pending=undefined
    throw error
  }
}

export function takeWorkflowRequest(){
  const text=pending?.text||''
  pending=undefined
  return text
}
