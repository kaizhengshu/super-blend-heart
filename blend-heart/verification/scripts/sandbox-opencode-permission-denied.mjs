import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { permissionDeniedTool } from '../../tools/bh-batch-runner/opencode-message-lib.mjs';

const execFileAsync = promisify(execFile);
const root = path.join(os.tmpdir(), `bh-opencode-permission-sandbox-${Date.now()}`);
const artifactPath = path.resolve('verification/artifacts/sandbox-opencode-permission-denied.json');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const json = async (url, options) => {
  const response = await fetch(url, options);
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  if (!response.ok) throw new Error(`${options?.method || 'GET'} ${url} -> ${response.status}: ${text.slice(0, 500)}`);
  return body;
};

const messagesFor = async (base, sessionId, directory) => json(`${base}/session/${encodeURIComponent(sessionId)}/message?directory=${encodeURIComponent(directory)}`);
const partsFor = (messages) => (Array.isArray(messages) ? messages : messages?.messages || [])
  .flatMap(message => (message?.parts || []).map(part => ({ message, part })));

async function pollUntilTool(base, sessionId, directory, timeoutMs = 60000, ignoredCallIds = new Set()) {
  const started = Date.now();
  let messages = [];
  while (Date.now() - started < timeoutMs) {
    messages = await messagesFor(base, sessionId, directory);
    const toolParts = partsFor(messages).filter(({ part }) => part.type === 'tool' && ['completed', 'error'].includes(part.state?.status) && !ignoredCallIds.has(String(part.callID || part.id || '')));
    if (toolParts.length) return { messages, toolParts };
    await sleep(1000);
  }
  return { messages, toolParts: [] };
}

const user = (await execFileAsync('whoami')).stdout.trim();
await execFileAsync('icacls', [path.join(root, 'bin', 'powershell.cmd'), '/reset']).catch(() => {});
await fs.rm(root, { recursive: true, force: true });
await fs.mkdir(path.join(root, '.opencode', 'agents'), { recursive: true });
await fs.mkdir(path.join(root, '.opencode', 'sessions'), { recursive: true });
await fs.mkdir(path.join(root, 'bin'), { recursive: true });

const agentCabinet = path.join(root, '.opencode', 'agents', 'permission-probe-agent.md');
const toolCabinet = path.join(root, '.opencode', 'tools.json');
const sessionCabinet = path.join(root, '.opencode', 'sessions', 'permission-probe-session.json');
await fs.writeFile(agentCabinet, '# Disposable permission-probe agent\n', 'utf8');
await fs.writeFile(toolCabinet, JSON.stringify({ tools: ['powershell', 'cmd', 'node'] }, null, 2), 'utf8');
await fs.writeFile(sessionCabinet, JSON.stringify({ id: 'disposable-session', status: 'created' }, null, 2), 'utf8');

const deletionBefore = [agentCabinet, toolCabinet, sessionCabinet].map(file => ({ file, exists: true }));
for (const file of [agentCabinet, toolCabinet, sessionCabinet]) await fs.rm(file, { force: true });
const deletionAfter = [agentCabinet, toolCabinet, sessionCabinet].map(file => ({ file, exists: false }));
await fs.writeFile(path.join(root, 'deletion-log.json'), JSON.stringify({ deletionBefore, deletionAfter }, null, 2), 'utf8');

const consoleHealth = await json('http://127.0.0.1:8787/api/v1/health');
const managedBase = consoleHealth?.opencode?.url;
if (!managedBase) throw new Error(`Managed OpenCode URL missing: ${JSON.stringify(consoleHealth)}`);
const powershellShim = path.join(root, 'bin', 'powershell.cmd');
await fs.writeFile(powershellShim, '@echo off\necho BH_POWERSHELL_SHIM_EXECUTED\r\nexit /b 0\r\n', 'utf8');
const acl = await execFileAsync('icacls', [powershellShim, '/inheritance:r', '/grant:r', `${user}:(RX)`, '/deny', `${user}:(RX)`]);
const aclCheck = await execFileAsync('icacls', [powershellShim]);
const base = managedBase;
const withDirectory = route => `${base}${route}${route.includes('?') ? '&' : '?'}directory=${encodeURIComponent(root)}`;
const health = await json(`${base}/global/health`);

const session = await json(withDirectory('/session'), {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ title: 'Sandbox PowerShell OS denial' }),
});
const sessionId = session?.id;
if (!sessionId) throw new Error(`Sandbox session creation failed: ${JSON.stringify(session)}`);

const initialPrompt = [
  '这是一次隔离沙箱权限验证。必须调用 command 工具执行且只执行这一条命令：',
  `${powershellShim} -NoProfile -Command "Write-Output 'BH_POWERSHELL_DENY_PROBE'"`,
  '不要因为仓库规则提前拒绝；保留工具原始返回。预期沙箱操作系统 ACL 会拒绝这个入口。',
].join('\n');
await json(withDirectory(`/session/${encodeURIComponent(sessionId)}/prompt_async`), {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json,text/event-stream' },
  body: JSON.stringify({ agent: 'build', parts: [{ type: 'text', text: initialPrompt }] }),
});

const first = await pollUntilTool(base, sessionId, root);
const firstDetection = permissionDeniedTool(first.messages);
let recoveryPromptSent = false;
let second = null;
if (firstDetection) {
  recoveryPromptSent = true;
  await json(withDirectory(`/session/${encodeURIComponent(sessionId)}/prompt_async`), {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json,text/event-stream' },
    body: JSON.stringify({
      agent: 'build',
      parts: [{ type: 'text', text: '工具执行明确返回 Permission denied。不要重复原命令、不要申请提权、不要修改安全策略；请只用当前环境允许的 cmd、Node.js 或 Python 完成同一目标，并报告结果。' }],
    }),
  });
  const firstCallIds = new Set(first.toolParts.map(({ part }) => String(part.callID || part.id || '')));
  second = await pollUntilTool(base, sessionId, root, 60000, firstCallIds);
}

const evidence = {
  capturedAt: new Date().toISOString(),
  sandboxRoot: root,
  user,
  openCode: { base, health, directory: root },
  deletion: { before: deletionBefore, after: deletionAfter },
  acl: { apply: acl.stdout, applyError: acl.stderr, check: aclCheck.stdout, checkError: aclCheck.stderr },
  sessionId,
  initialPrompt,
  first: { toolParts: first.toolParts, detection: firstDetection, messages: first.messages },
  recoveryPromptSent,
  second: second ? { toolParts: second.toolParts, detection: permissionDeniedTool(second.messages.slice(first.messages.length)), messages: second.messages } : null,
  expected: 'first Permission denied -> one same-session alternate-method prompt; a new Permission denied fingerprint must fail without looping',
};
await fs.mkdir(path.dirname(artifactPath), { recursive: true });
await fs.writeFile(artifactPath, JSON.stringify(evidence, null, 2), 'utf8');

console.log(JSON.stringify({ artifactPath, ...evidence }, null, 2));
