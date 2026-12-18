// Read-only cache for one mounted view. No persistence or reuse across
// different consoles. A stale response must not replace a newer snapshot.
export function createConditionalReader(load,{valid,invalid,changed}){
 let latest
 return async signal=>{
  const known=/^[a-f0-9]{64}$/.test(latest?.version||'')?latest.version:undefined
  const response=await load(signal,known)
  if(signal?.aborted)return latest
  if(response?.unchanged){
   if(known&&latest?.version===known&&response.version===known)return latest
   latest=undefined
   throw Error(changed)
  }
  if(!valid(response))throw Error(invalid)
  latest=response
  return latest
 }
}
