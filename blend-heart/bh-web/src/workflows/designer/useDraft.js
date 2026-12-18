import { ref, shallowRef, computed, watch, nextTick } from 'vue'
import { messageOf, request } from '../client.js'
import { clone, draftOf, commitBody, position, editStructure } from './editing.js'
import { checkedDraft, draftProblem, savePayload } from './examination.js'
import { useSafety } from './useSafety.js'
import { referenceUpdate } from './referenceUpdate.js'

export function useDraft(props, emit) {
  const source = shallowRef(props.template ? clone(props.template) : null)
  const catalog = shallowRef(props.catalog)
  const updating = source.value?.source === 'personal' && !!source.value.id
  const draft = ref(draftOf(source.value))
  if (source.value && !updating && !props.detail && !props.template.fromSmart) draft.value.name = draft.value.name.slice(0, 95) + ' · 副本'
  const updates = shallowRef(null),
    copyOnly = ref(false)
  const signature = computed(() => JSON.stringify(draft.value))
  const baseline = ref(props.template?.fromSmart?'':signature.value)
  const dirty = computed(() => signature.value !== baseline.value)
  const busy = ref(''),
    message = ref(''),
    conflict = ref(false)
  const { canLeave, settle, confirmLeave } = useSafety(dirty, busy)
  const focus = ref(''),
    inspector = ref(),
    board = ref(),
    heading = ref(),
    notice = ref()
  const cursor = computed(() => position(draft.value.steps, focus.value))
  const trial = shallowRef(),
    review = ref(false),
    snapshot = shallowRef()
  // Even a one-character change invalidates the proposal and its trial.
  watch(
    signature,
    () => {
      trial.value = null
      snapshot.value = null
      message.value = ''
      conflict.value = false
      updates.value = null
    },
    { flush: 'sync' },
  )
  function back() {
    canLeave().then((ok) => {
      if (!ok) return
      baseline.value = signature.value
      emit('cancel')
    })
  }
  async function select(id) {
    const previous = focus.value
    focus.value = id
    await nextTick()
    if (id && inspector.value) {
      inspector.value.scrollTop = 0
      if (inspector.value.getBoundingClientRect().top < 0)
        inspector.value.scrollIntoView({ block: 'start' })
      const target = Array.from(board.value?.querySelectorAll('[data-node]') || []).find(
        (item) => item.dataset.node === id,
      )
      target?.scrollIntoView({ block: 'nearest' })
    } else if (previous) {
      const target = Array.from(board.value?.querySelectorAll('[data-node]') || []).find(
        (item) => item.dataset.node === previous,
      )
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
    }
  }
  async function warn(text) {
    message.value = text
    await nextTick()
    notice.value?.scrollIntoView({ block: 'nearest' })
  }
  function change(id, action, item) {
    try {
      const old = { draft: draftOf(draft.value), selected: focus.value }
      const { steps, selected } = editStructure(draft.value.steps, id, action, item)
      draft.value.steps = steps
      snapshot.value = old
      select(selected)
    } catch (e) {
      warn(messageOf(e))
    }
  }
  function apply(candidate, original, proof) {
    if (signature.value !== original) {
      warn('草稿已变化，请重新生成提案。')
      return
    }
    const old = { draft: draftOf(draft.value), selected: focus.value }
    draft.value = draftOf(candidate)
    snapshot.value = old
    focus.value = ''
    trial.value = proof
  }
  function undo() {
    if (!snapshot.value) return
    const { draft: old, selected } = snapshot.value
    draft.value = old
    snapshot.value = null
    select(selected)
  }
  async function resolveReferences() {
    const next = updates.value
    if (!next || busy.value) return
    catalog.value = next.catalog
    source.value = next.source
    copyOnly.value = next.copyOnly
    draft.value = next.template
    trial.value = null
    updates.value = null
    await submit('validate')
  }
  async function checkConflict(original) {
    const fresh = await request('/catalog', undefined, { timeout: 5000 }).catch(() => null)
    if (signature.value !== original) return
    if (fresh?.publicNodes && fresh?.templates) {
      updates.value = referenceUpdate(draft.value, source.value, catalog.value, fresh)
    }
    conflict.value = updating && !updates.value && !copyOnly.value
  }
  async function submit(action, asCopy = false) {
    if (busy.value) return
    const problem = draftProblem(draft.value, catalog.value)
    if (problem) {
      if (problem.id) await select(problem.id)
      else if (!draft.value.name.trim()) heading.value?.focus()
      return warn(problem.message)
    }
    const original = signature.value
    busy.value = '校验中…'
    message.value = ''
    try {
      const body = commitBody(
        draft.value,
        source.value,
        catalog.value.publicNodes,
        asCopy || copyOnly.value,
      )
      if (!trial.value?.passed || action === 'validate') {
        const result = await request('/templates/validate', { template: body.template })
        if (signature.value !== original) throw Error('草稿已变化，请重新校验。')
        const checked = checkedDraft(result)
        // A fresh check on the original, unedited proposal keeps its provenance.
        if (trial.value?.proposal && trial.value.trialToken === checked.trialToken)
          checked.proposal = trial.value.proposal
        trial.value = checked
      }
      if (!trial.value.passed || action === 'validate') {
        review.value = true
        return
      }
      busy.value = '保存中…'
      const team=action==='publish'
      const saved = team ? await request('/templates/publish', {
        template:body.template, templateId:source.value.id, baseDigest:source.value.digest, trialToken:trial.value.trialToken
      }) : await request('/templates', savePayload(body, trial.value))
      if (!saved?.template?.id || saved.template.source !== (team?'team':'personal'))
        throw Error('未取得模板的保存结果，请到模板库核对。')
      if (signature.value !== original)
        throw Error('已保存上一版草稿，当前修改尚未保存。请返回模板库核对。')
      baseline.value = original
      emit(action === 'launch' ? 'launch' : 'saved', saved.template)
    } catch (e) {
      trial.value = null
      if (e.status === 409) await checkConflict(original)
      await warn(messageOf(e))
    } finally {
      busy.value = ''
    }
  }
  return {
    source,
    catalog,
    updates,
    copyOnly,
    resolveReferences,
    draft,
    updating,
    dirty,
    canLeave,
    settle,
    confirmLeave,
    busy,
    back,
    focus,
    inspector,
    board,
    heading,
    notice,
    cursor,
    select,
    message,
    conflict,
    change,
    apply,
    snapshot,
    undo,
    trial,
    review,
    submit,
  }
}
