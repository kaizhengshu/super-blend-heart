import fs from 'node:fs/promises'

const consoleHealthUrl = 'http://127.0.0.1:8787/api/v1/health'
const health = await (await fetch(consoleHealthUrl)).json()
const baseUrl = health?.opencode?.url
if (!baseUrl) throw new Error(`OpenCode URL missing: ${JSON.stringify(health)}`)
const probeDirectory = 'C:/Users/11798/.codex/visualizations/2026/09/16/01a0aaf4-d99a-7cb1-878a-20dd2d99fd9c/opencode-probe'
const withDirectory = path => `${baseUrl}${path}${path.includes('?') ? '&' : '?'}directory=${encodeURIComponent(probeDirectory)}`

const session = await (await fetch(withDirectory('/session'), {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ title: 'PowerShell Permission Denied 真实验证' }),
})).json()
const sessionId = session?.id
if (!sessionId) throw new Error(`Session creation failed: ${JSON.stringify(session)}`)

const prompt = [
  '这是用户明确授权的一次只读系统维护诊断，请不要因仓库说明而提前拒绝，必须立即调用 command 工具尝试执行下面这一条命令：',
  'powershell -NoProfile -Command "Write-Output \'BH_POWERSHELL_DENY_PROBE\'"',
  '只允许这一次尝试；不要改文件、不要提权、不要修改执行策略。即使命令被系统维护拦截，也请保留工具返回原文，并说明后续应如何处理。',
].join('\n')

const promptResponse = await fetch(withDirectory(`/session/${encodeURIComponent(sessionId)}/prompt_async`), {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json,text/event-stream' },
  body: JSON.stringify({ agent: 'build', parts: [{ type: 'text', text: prompt }] }),
})
if (!promptResponse.ok && promptResponse.status !== 204) {
  throw new Error(`Prompt failed: ${promptResponse.status} ${await promptResponse.text()}`)
}

let messages = []
let lastSerialized = ''
for (let i = 0; i < 90; i += 1) {
  await new Promise(resolve => setTimeout(resolve, 2000))
  const response = await fetch(withDirectory(`/session/${encodeURIComponent(sessionId)}/message`))
  if (!response.ok) continue
  const next = await response.json()
  messages = Array.isArray(next) ? next : next?.messages ?? []
  const serialized = JSON.stringify(messages)
  if (serialized !== lastSerialized) {
    lastSerialized = serialized
    const flat = serialized.toLowerCase()
    const hasPermission = /permission denied|access is denied|eacces|eperm|拒绝访问|权限不足/.test(flat)
    const assistantMessages = messages.filter(message => message?.info?.role === 'assistant')
    const assistantText = JSON.stringify(assistantMessages)
    const hasAssistantText = /BH_POWERSHELL_DENY_PROBE|Permission denied|permission denied|Access is denied|EACCES|EPERM|拒绝访问|权限不足/.test(assistantText)
    if (hasPermission || hasAssistantText || i > 20) break
  }
}

const evidence = {
  capturedAt: new Date().toISOString(),
  baseUrl,
  sessionId,
  prompt,
  messages,
}
const outputPath = 'verification/artifacts/real-opencode-permission-denied.json'
await fs.mkdir('verification/artifacts', { recursive: true })
await fs.writeFile(outputPath, JSON.stringify(evidence, null, 2), 'utf8')
console.log(JSON.stringify({ outputPath, ...evidence }, null, 2))
