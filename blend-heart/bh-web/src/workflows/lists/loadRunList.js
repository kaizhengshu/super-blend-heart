// Read-only cache for one mounted overview. No persistence or reuse across
// different consoles. A stale response must not replace a newer snapshot.
export function createRunListReader(load){
 let latest
 return async signal=>{
  const known=/^[a-f0-9]{64}$/.test(latest?.version||'')?latest.version:undefined
  const response=await load(signal,known)
  if(signal?.aborted)return latest
  if(response?.unchanged){
   if(known&&latest?.version===known&&response.version===known)return latest
   latest=undefined
   throw Error('无法核对运行记录版本，请重新刷新')
  }
  if(!Array.isArray(response?.runs))throw Error('未收到可读取的运行记录')
  latest=response
  return latest
 }
}
