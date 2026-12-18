import { onUnmounted, ref } from 'vue'

export const missionLabels = {
  draft: '未开始',
  running: '执行中',
  waiting_human: '待人工处理',
  paused: '已暂停',
  succeeded: '已完成',
  failed: '失败',
  cancelled: '已取消',
  unknown: '状态未知',
}

export const missionTags = { succeeded: 'success', failed: 'danger', cancelled: 'info' }
export const isTerminal = (record) => Object.hasOwn(missionTags, record.status)

// On narrow screens the fixed action column covers the adjacent status.
// Keep the status and progress with the row title instead.
export function useCompactTable() {
  const media = window.matchMedia('(max-width: 700px)')
  const compact = ref(media.matches)
  const update = () => {
    compact.value = media.matches
  }
  media.addEventListener('change', update)
  onUnmounted(() => media.removeEventListener('change', update))
  return compact
}
