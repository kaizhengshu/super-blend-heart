// The provider must bind the final assistant message to the submitted user turn.
// A session being idle is not itself a result.
export function boundFinal(messages,turn,runId){
  if(!runId||turn.finish!=='stop'||turn.error||!turn.completed||
    !turn.text?.trim()||turn.completed<turn.userCreated)return false
  const last=messages.at(-1)?.info
  if(last?.role!=='assistant'||!last.parentID||last.time?.completed!==turn.completed)return false
  const parent=messages.find(m=>m.info?.id===last.parentID)
  return parent?.info?.role==='user'&&parent.parts?.some(p=>
    p.type==='text'&&p.text?.split('\n').includes('BH 跑次 '+runId))===true
}
