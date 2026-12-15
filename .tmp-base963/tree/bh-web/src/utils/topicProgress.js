/** 解析 topic-progress.md（与 bh-topic-progress-lib 字段对齐） */
export function parseTopicProgress(text) {
  const raw = String(text || '').replace(/\r\n/g, '\n')
  const pick = (key) => {
    const m = raw.match(new RegExp(`^-\\s*${key}\\s*:\\s*(.*)$`, 'm'))
    return m ? String(m[1] || '').trim() : ''
  }
  const hints = []
  const lines = raw.split('\n')
  let nh = -1
  for (let i = 0; i < lines.length; i++) {
    if (/^-\s*native_hint:\s*/.test(lines[i])) {
      nh = i
      break
    }
  }
  if (nh >= 0) {
    const inline = lines[nh].replace(/^-\s*native_hint:\s*/, '').trim()
    if (inline && inline !== '[]') hints.push(inline)
    for (let i = nh + 1; i < lines.length; i++) {
      const line = lines[i]
      if (/^\s+-\s+\S/.test(line)) {
        hints.push(line.replace(/^\s+-\s+/, '').trim())
        continue
      }
      if (/^-\s+\w/.test(line) || /^#/.test(line)) break
      if (line.trim() === '') continue
      break
    }
  }
  return {
    updated: pick('updated'),
    summary: pick('summary'),
    next: pick('next'),
    native_hint: hints,
  }
}
