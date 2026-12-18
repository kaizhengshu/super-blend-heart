import {computed,nextTick,ref} from 'vue'
import {useRoute,useRouter} from 'vue-router'

const pageSize=30
export function useListPaging(rows,pageKey){
 const route=useRoute(),router=useRouter(),listStart=ref()
 const pageCount=computed(()=>Math.max(1,Math.ceil(rows.value.length/pageSize)))
 const pageNumber=computed(()=>{
  const raw=route.query[pageKey]
  const n=typeof raw==='string'&&/^[1-9][0-9]{0,6}$/.test(raw)?Number(raw):1
  return Math.min(n,pageCount.value)
 })
 const visibleRows=computed(()=>rows.value.slice((pageNumber.value-1)*pageSize,pageNumber.value*pageSize))
 async function go(page){
  if(!Number.isSafeInteger(page)||page<1||page>pageCount.value||page===pageNumber.value)return
  await router.replace({path:route.path,query:{...route.query,[pageKey]:page===1?undefined:String(page)}})
  await nextTick()
  listStart.value?.focus({preventScroll:true})
  listStart.value?.scrollIntoView({block:'start'})
 }
 return {listStart,pageCount,pageNumber,visibleRows,go}
}
