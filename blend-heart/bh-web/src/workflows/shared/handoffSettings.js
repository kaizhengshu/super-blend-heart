// Keep this identifier independent of the filename, which can be edited later.
export function nextHandoffKey(outputs, reserved = []) {
  const keys = new Set([...outputs.map(item => item.key), ...reserved])
  let i = 1
  while (keys.has('handoff.' + i)) i += 1
  return 'handoff.' + i
}

export function handoffLabel(slot) {
  return slot.kind === 'manifest'
    ? (slot.scope ? slot.scope + ' / 文件组' : '动态文件组')
    : (slot.relativePath || '未填写文件名')
}
