// These are public reasons only. Lease keys, file identities and other runs
// deliberately do not cross into the operator interface.
export function workspaceWait(state){
 if(state?.status!=='blocked')return ''
 if(state.reason==='历史写入范围待核实，暂停新写入；读取不受影响')return 'unknown'
 if(state.reason==='工作区正在写入，等待前一项完成')return 'busy'
 return ''
}
