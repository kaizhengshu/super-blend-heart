import {onBeforeUnmount,onMounted,nextTick,watch} from 'vue'

// View offsets only. No document body or operator input is persisted.
const offsets=new Map()
export function useReadingPosition(element,key){
 function save(id){
  if(!element.value||!id)return
  offsets.delete(id)
  offsets.set(id,element.value.scrollTop)
  if(offsets.size>64)offsets.delete(offsets.keys().next().value)
 }
 function restore(){
  const position=offsets.get(key())||0
  nextTick(()=>{if(element.value)element.value.scrollTop=position})
 }
 watch(key,(_,old)=>{save(old);restore()})
 onMounted(restore)
 onBeforeUnmount(()=>save(key()))
 return restore
}
