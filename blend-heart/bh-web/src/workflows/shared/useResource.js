import {onMounted, onBeforeUnmount, ref, shallowRef, watch} from 'vue'

// Keep the previous data on refresh failure. Never replace a newer response with
// a late one, or abort a write when the view is closed.
export function useResource(load, { interval=0, watchKey, enabled=()=>true }={}){
 const value=shallowRef(null)
 const error=shallowRef(null)
 const loading=ref(false)
 let timer,controller,disposed=false
 function cancel(){
   controller?.abort()
   controller=null
   loading.value=false
   clearTimeout(timer)
 }
 function schedule(){
   clearTimeout(timer)
   if(interval&&!disposed)timer=setTimeout(poll,interval)
 }
 function poll(){
   if(!disposed && !loading.value && enabled() && document.visibilityState!=="hidden")refresh()
   else schedule()
 }
 function set(data){
   if(disposed)return
   cancel()
   error.value=null
   value.value=data
   schedule()
 }
 async function refresh(){
   if(disposed)return
   cancel()
   const c=new AbortController()
   controller=c
   loading.value=true
   try{
     const result=await load(c.signal)
     if(c.signal.aborted)return
     value.value=result
     error.value=null
     return result
   }catch(e){
     if(!c.signal.aborted)error.value=e
   }finally{
     if(controller===c){
       loading.value=false
       controller=null
       schedule()
     }
   }
 }
 onMounted(()=>{
   if(interval)document.addEventListener("visibilitychange",poll)
   refresh()
 })
 if(watchKey)watch(watchKey,()=>{
   value.value=null
   error.value=null
   refresh()
 })
 onBeforeUnmount(()=>{
   disposed=true
   cancel()
   document.removeEventListener("visibilitychange",poll)
 })
 return {value,loading,error,refresh,cancel,set}
}
