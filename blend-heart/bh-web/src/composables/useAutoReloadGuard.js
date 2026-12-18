import {onBeforeUnmount,onMounted} from 'vue'

const request='bh:before-auto-reload'

export function mayAutoReload(target=window){
  return target.dispatchEvent(new Event(request,{cancelable:true}))
}

// Do not synthesize "beforeunload": it also belongs to deliberate navigation
// and may show a browser dialog. Only an automatic version check uses this vote.
export function useAutoReloadGuard(blocked){
  const vote=event=>{if(blocked())event.preventDefault()}
  onMounted(()=>window.addEventListener(request,vote))
  onBeforeUnmount(()=>window.removeEventListener(request,vote))
}
