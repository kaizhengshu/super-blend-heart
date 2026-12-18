import { ref, onBeforeUnmount, onMounted } from 'vue'
import {useAutoReloadGuard} from '../../composables/useAutoReloadGuard.js'

// The shell asks before a route change. The same decision is used for back
// buttons and switching public nodes. Cancelling always keeps the draft.
export function useSafety(dirty, busy) {
  const confirmLeave = ref(false)
  let waiting
  useAutoReloadGuard(()=>dirty.value||busy.value||!!waiting)
  function settle(answer) {
    const decision = waiting
    waiting = undefined
    confirmLeave.value = false
    decision?.(answer)
  }
  async function canLeave() {
    if (busy.value || waiting) return false
    if (!dirty.value) return true
    confirmLeave.value = true
    return new Promise((resolve) => {
      waiting = resolve
    })
  }
  function onUnload(e) {
    if (!dirty.value && !busy.value) return
    e.preventDefault()
    e.returnValue = ''
  }
  onMounted(() => window.addEventListener('beforeunload', onUnload))
  onBeforeUnmount(() => {
    settle(false)
    window.removeEventListener('beforeunload', onUnload)
  })
  return { canLeave, confirmLeave, settle }
}
