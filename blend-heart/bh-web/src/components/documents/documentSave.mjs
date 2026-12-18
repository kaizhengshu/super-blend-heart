// Keep the committed snapshot distinct from the live buffer. A user can type
// while the write is running; that newer text has not been saved.
export async function writeDocumentSnapshot({ content, version, write }) {
  try {
    const value = await write(content, version)
    return { status:'saved', content, value }
  } catch (error) {
    return { status:error?.status===409 || error?.body?.code==='file_conflict' ? 'conflict' : 'error', error }
  }
}

export async function confirmDocumentNavigation({ busy, dirty, confirm, save, isDirty }) {
  if (busy) return false
  if (!dirty) return true
  const action = await confirm()
  if (action === 'discard') return true
  if (action !== 'save') return false
  const outcome = await save()
  return outcome.status==='saved' && !isDirty()
}
