import { computed, ref, shallowRef, watch, nextTick } from 'vue'
import { request, messageOf } from '../client.js'
import { nodesOf } from '../present.js'
import { contentKeys, clone } from './editing.js'
import { publishable } from './examination.js'
import { useSafety } from './useSafety.js'

function textOf(node) {
  return Object.fromEntries(contentKeys.map((key) => [key, node?.[key] || '']))
}
export function useLibrary(props, emit) {
  const list = computed(() => props.catalog.publicNodes || [])
  const allowed = computed(() => props.catalog.capabilities?.canPublish === true)
  const query = ref(''),
    original = shallowRef(null),
    patch = ref({}),
    restore = ref('')
  const error = ref(''),
    success = ref(''),
    busy = ref(false),
    review = shallowRef(),
    detail = ref()
  const current = computed(() => list.value.find((item) => item.id === original.value?.id))
  const stale = computed(
    () => Boolean(original.value) && original.value.version !== current.value?.version,
  )
  const filtered = computed(() => {
    const q = query.value.trim().toLowerCase()
    return list.value.filter((item) => [item.id, item.name].join(' ').toLowerCase().includes(q))
  })
  const references = computed(() =>
    (props.catalog.templates || []).filter((t) => nodesOf(t).some((n) => n.ref === original.value?.id)),
  )
  const edited = computed(() => JSON.stringify(textOf(original.value)) !== JSON.stringify(patch.value))
  const dirty = computed(() => !!original.value && (edited.value || !!restore.value))
  const { canLeave, confirmLeave, settle } = useSafety(dirty, busy)
  const canCheck = computed(
    () =>
      allowed.value &&
      !stale.value &&
      !busy.value &&
      (restore.value || (edited.value && contentKeys.every((k) => patch.value[k]?.trim()))),
  )
  function setBase(item) {
    original.value = item ? clone(item) : null
    patch.value = textOf(item)
    restore.value = ''
    review.value = null
    error.value = ''
    success.value = ''
  }
  watch(
    list,
    (items) => {
      if (!dirty.value && !busy.value && !review.value) {
        const next = current.value || items[0]
        if (original.value?.id !== next?.id || original.value?.version !== next?.version) setBase(next)
        else if (next) original.value = clone(next)
      }
    },
    { immediate: true },
  )
  async function choose(item) {
    if (item?.id === original.value?.id && !stale.value) return
    if (!(await canLeave())) return
    setBase(item)
    await nextTick()
    if (detail.value?.getBoundingClientRect().top > window.innerHeight / 2)
      detail.value.scrollIntoView({ block: 'start' })
  }
  async function cancel() {
    if (!(await canLeave())) return
    setBase(current.value)
    emit('cancel')
  }
  async function check() {
    if (!canCheck.value) return
    const { id, version } = original.value
    const input = restore.value ? { id, restore: restore.value } : { id, patch: clone(patch.value) }
    error.value = ''
    success.value = ''
    busy.value = true
    try {
      const report = await request('/nodes/check', input)
      if (
        !report?.candidate?.version ||
        !Array.isArray(report.tests) ||
        !report.tests.length ||
        !Array.isArray(report.affected) ||
        !report.token
      )
        throw Error('未取得完整验证报告，无法发布。请重新验证。')
      if (
        report.candidate.id !== id ||
        Number(report.candidate.version) !== Number(version) + 1 ||
        stale.value
      )
        throw Error('公共节点版本已更新，请返回模板库刷新后重新核对。')
      review.value = { input, report }
    } catch (e) {
      error.value = messageOf(e)
    } finally {
      busy.value = false
    }
  }
  async function publish() {
    if (!review.value || busy.value || error.value || stale.value) return
    const { input, report } = review.value
    if (!publishable(report, allowed.value)) return
    busy.value = true
    try {
      const result = await request('/nodes/publish', { ...input, token: report.token })
      if (result?.candidate?.id !== input.id || result?.candidate?.version !== report.candidate.version)
        throw Error('未能确认发布结果，请重新打开公共节点核对。')
      const versions = [original.value.version, ...(original.value.versions || [])]
      const releases = result.release
        ? [result.release, ...(original.value.releases || versions.map((version) => ({ version })))]
        : undefined
      setBase({ ...result.candidate, versions, releases })
      success.value = '已发布 v' + result.candidate.version + '。下次发起时自动更新。'
      emit('changed')
    } catch (e) {
      error.value = messageOf(e)
    } finally {
      busy.value = false
    }
  }
  return {
    list,
    allowed,
    query,
    original,
    patch,
    restore,
    error,
    success,
    busy,
    review,
    detail,
    current,
    stale,
    filtered,
    references,
    edited,
    dirty,
    canLeave,
    confirmLeave,
    settle,
    canCheck,
    setBase,
    choose,
    cancel,
    check,
    publish,
  }
}
