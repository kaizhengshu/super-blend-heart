import { createRongrongChatHub } from '../../bh-agent/personal/chat-hub.mjs';
import { checkPersonalRequest } from '../../bh-agent/personal/routes.mjs';
import { streamRongrongChat, cancelRongrongChat, readRongrongChat, clearRongrongChat } from '../../.opencode/lib/bh-agent-lib.js';

const hub = createRongrongChatHub({ run: streamRongrongChat, cancel: cancelRongrongChat });
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function body(req) {
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw Object.assign(new Error('请使用application/json。'), { status: 415 });
  let bytes = 0; const chunks = [];
  for await (const chunk of req) { bytes += chunk.length; if (bytes > 100000) throw Object.assign(new Error('消息过长。'), { status: 413 }); chunks.push(chunk); }
  try { const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(); return parsed; }
  catch { throw Object.assign(new Error('消息格式无效。'), { status: 400 }); }
}
export async function handleRongrongChatRoute(root, req, res, url) {
  const path = url.pathname.replace(/\/+$/, '');
  if (path !== '/api/v1/agent/chat' && !path.startsWith('/api/v1/agent/chat/')) return false;
  try {
    checkPersonalRequest(req);
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return true; }
    if (path === '/api/v1/agent/chat' && req.method === 'GET') {
      const history = await readRongrongChat(root);
      const active = hub.snapshot(root);
      // A restarted process has no hub turn; the engine's persisted state still takes precedence.
      json(res, 200, active.requestId ? { ...history, ...active, userText: active.message } : history); return true;
    }
    if (path === '/api/v1/agent/chat' && req.method === 'DELETE') {
      const current = hub.snapshot(root);
      if (current.busy) await hub.cancel(root, current.requestId);
      else await cancelRongrongChat(root);
      clearRongrongChat(root); hub.clear(root); json(res, 200, { ok: true }); return true;
    }
    if (path === '/api/v1/agent/chat/cancel' && req.method === 'POST') {
      const input = await body(req);
      const current = hub.get(root, input.requestId);
      json(res, 200, current ? await hub.cancel(root, input.requestId) : await cancelRongrongChat(root, input.requestId)); return true;
    }
    if (path !== '/api/v1/agent/chat/stream') return false;
    let requestId;
    if (req.method === 'POST') {
      const input = await body(req);
      requestId = input.requestId || crypto.randomUUID();
      hub.start(root, { requestId, message: input.message || input.text });
    } else if (req.method === 'GET') {
      requestId = url.searchParams.get('requestId');
      if (!hub.get(root, requestId)) { json(res, 404, { message: '此轮对话已不在恢复窗口，请同步聊天记录。' }); return true; }
    } else { json(res, 405, { message: '不支持此请求方式。' }); return true; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    res.flushHeaders();
    let closed = false, blocked = false, needsSnapshot = false;
    let unsubscribe = () => {};
    const cleanup = () => { closed = true; clearInterval(heartbeat); unsubscribe(); res.off('drain', drain); };
    const send = (type, data) => {
      if (closed || res.destroyed || res.writableEnded) return;
      if (blocked) { needsSnapshot = true; return; }
      blocked = !res.write(`id: ${data.seq || 0}\nevent: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
      if (type === 'done' || type === 'error') { res.end(); cleanup(); }
    };
    const drain = () => {
      blocked = false;
      if (needsSnapshot && !closed) { needsSnapshot = false; const stop = hub.subscribe(root, requestId, send); stop(); }
    };
    const heartbeat = setInterval(() => { if (!closed && !blocked && !res.destroyed) blocked = !res.write(': heartbeat\n\n'); }, 10000);
    heartbeat.unref?.();
    res.on('drain', drain);
    res.on('close', cleanup);
    unsubscribe = hub.subscribe(root, requestId, send);
    if (closed) unsubscribe();
    return true;
  } catch (error) {
    if (!res.headersSent) json(res, error.status || 500, { message: error.status ? error.message : '融融暂时无法处理消息。', error: error.code });
    else res.end();
    return true;
  }
}
