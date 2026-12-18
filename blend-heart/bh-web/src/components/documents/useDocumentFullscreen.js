import { onBeforeUnmount, onMounted, ref } from 'vue'

export function useDocumentFullscreen() {
  const focused = ref(false)
  function changed() { focused.value = !!document.fullscreenElement }
  function escape(event) {
    if (event.key==='Escape' && !document.fullscreenElement && !event.defaultPrevented) focused.value=false
  }
  async function toggle() {
    if(focused.value){
      if(document.fullscreenElement) {
        try { await document.exitFullscreen() } catch { return }
      }
      focused.value=false
    } else {
      try {
        if(document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen()
        else focused.value=true
      } catch { focused.value=true }
    }
  }
  onMounted(()=>{
    document.addEventListener('fullscreenchange',changed)
    window.addEventListener('keydown',escape)
  })
  onBeforeUnmount(()=>{
    document.removeEventListener('fullscreenchange',changed)
    window.removeEventListener('keydown',escape)
    if(focused.value && document.fullscreenElement) void document.exitFullscreen().catch(()=>{})
  })
  return { focused, toggle }
}
