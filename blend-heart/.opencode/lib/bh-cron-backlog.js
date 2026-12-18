import {createHash} from 'node:crypto'

const transient=new Set(['skipped_dependency','skipped_resource_busy','skipped_overlap','skipped_topic_busy','skipped_global_busy','global_busy_queue','skipped_pack_busy'])
export const cronVersion=job=>createHash('sha256').update(JSON.stringify(job)).digest('hex')

// Freeze the request at the scheduled minute. Coalescing only applies to a
// contiguous group with the same version. Never reinterpret an old occurrence.
export function cronDebt(job,pending,due,now) {
  const groups=structuredClone(pending?.groups||[])
  const version=cronVersion(job)
  if(due){
    let tail=groups.at(-1)
    if(tail?.version!==version){
      tail={version,job,slots:[]}
      groups.push(tail)
    }
    const at=new Date(Math.floor(now.getTime()/60000)*60000).toISOString()
    const slot={at}
    if(job.catchUp==='latest'&&tail.slots.length){
      slot.replaced=tail.slots.flatMap(s=>[...(s.replaced||[]),s.at])
      tail.slots=[]
    }
    tail.slots.push(slot)
  }
  const head=groups[0]
  const slot=head?.slots[0]
  return {
    ready:!!slot,
    request:slot&&{...head.job,occurrence:{...slot,version:head.version},historical:head.version!==version},
    after(attempt){
      if(attempt.started||!transient.has(attempt.reason))head.slots.shift()
      else slot.reason=attempt.reason
      for(const group of groups){
        const policy=group.job.runOnce?'skip':group.job.catchUp
        if(policy!=='latest'&&policy!=='all')group.slots=[]
      }
      const remaining=groups.filter(g=>g.slots.length)
      return remaining.length?{groups:remaining}:null
    }
  }
}
