import { randomBytes } from 'node:crypto';
import { opencodeAuthHeaders } from './opencode-probe-lib.mjs';
import { ChatTurnState, ChatStreamError } from './chat-stream-state.mjs';

/** Decode UTF-8, CRLF, multiline SSE and envelopes without leaking incomplete frames. */
export async function* readEventStream(body) {
  const decoder = new TextDecoder(); let buffer = '';
  const decode = block => {
    const data = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).replace(/^ /, '')).join('\n');
    if (!data || data === '[DONE]') return null;
    try { return JSON.parse(data); } catch { throw new ChatStreamError('protocol_error', 'OpenCode 返回了无法解析的事件数据。'); }
  };
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    let boundary;
    while ((boundary = /\r?\n\r?\n/.exec(buffer))) {
      const block = buffer.slice(0, boundary.index); buffer = buffer.slice(boundary.index + boundary[0].length);
      if (block.length > 4 * 1024 * 1024) throw new ChatStreamError('protocol_error', 'OpenCode 事件超过大小上限。');
      const event = decode(block); if (event) yield event;
    }
    if (buffer.length > 4 * 1024 * 1024) throw new ChatStreamError('protocol_error', 'OpenCode 事件超过大小上限。');
  }
  buffer += decoder.decode();
  if (buffer.trim()) { const event = decode(buffer); if (event) yield event; }
}
function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const onAbort = () => { clearTimeout(timer); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** A successful HTTP request alone is insufficient: SPA fallbacks and false mean no confirmation. */
export async function confirmOpencodeAbort(base, sessionId, { timeoutMs = 8000 } = {}) {
  if (!base || !sessionId) return false;
  try {
    const response = await fetch(`${base.replace(/\/$/, '')}/session/${encodeURIComponent(sessionId)}/abort`, { method: 'POST', headers: { ...opencodeAuthHeaders(base), Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) { await response.body?.cancel(); return false; }
    if (response.status === 204) { await response.body?.cancel(); return true; }
    const raw = (await response.text()).trim();
    if (raw === 'true') return true;
    try { const value = JSON.parse(raw); return value?.data === true || value?.ok === true; } catch { return false; }
  } catch { return false; }
}

/** One prompt, one turn reducer. Reconnect/reconciliation never resubmit a user message. */
export async function streamOpencodeChat({ base, sessionId, text, system, signal, onEvent = () => {}, idleTimeoutMs = 60000, maxDurationMs = 300000,
  reconcileTimeoutMs = 1600, finalizeGraceMs = 250, reconnectTimeoutMs = 2500, maxReconnects = 2 }) {
  const userId = `msg_${Date.now().toString(16)}${randomBytes(12).toString('hex')}`;
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason || new DOMException('已停止生成。', 'AbortError'));
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const headers = { ...opencodeAuthHeaders(base), 'Content-Type': 'application/json', Accept: 'application/json' };
  const url = base.replace(/\/$/, '');
  const state = new ChatTurnState(sessionId, userId);
  let inactivity, posted = false, completed = false, pump, firstResponse, reconnectTimer;
  let lastText = '', lastPhase = '';
  let transportFailure, failure;
  const toolStates = new Map();
  const deadline = setTimeout(() => controller.abort(new ChatStreamError('duration_timeout', '本轮回复超过最长等待时间，请重试。')), maxDurationMs);
  const touch = () => { clearTimeout(inactivity); inactivity = setTimeout(() => controller.abort(new ChatStreamError('idle_timeout', '未收到回复进展，已保留收到的内容，请重试。')), idleTimeoutMs); };
  const status = (phase, description) => { if (phase !== lastPhase) { lastPhase = phase; onEvent('status', { phase, text: description }); } };
  const publish = () => {
    controller.signal.throwIfAborted();
    const snapshot = state.snapshot();
    if (snapshot.error) throw snapshot.error;
    if (snapshot.text !== lastText) { lastText = snapshot.text; onEvent('delta', { text: lastText }); controller.signal.throwIfAborted(); }
    for (const tool of snapshot.tools) {
      const value = `${tool.name}:${tool.status}`;
      if (toolStates.get(tool.id) !== value) { toolStates.set(tool.id, value); onEvent('activity', tool); }
    }
    if (snapshot.tools.some(tool => ['pending', 'running'].includes(tool.status))) status('working', '正在使用工具');
    else if (snapshot.thinking && !snapshot.terminal) status('thinking', '正在思考');
    else if (snapshot.text) status('answering', '正在回复');
    return snapshot;
  };
  const reconcile = async () => {
    const beforeVersion = state.version;
    const response = await fetch(`${url}/session/${encodeURIComponent(sessionId)}/message`, { headers, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(1200)]) });
    if (response.status === 404 || response.status === 405) { await response.body?.cancel(); return null; }
    if (!response.ok) throw new ChatStreamError(response.status === 401 || response.status === 403 ? 'auth_error' : 'reconcile_error', `无法核对最终回复（${response.status}）。`);
    let body; try { body = await response.json(); } catch { throw new ChatStreamError('protocol_error', 'OpenCode 最终回复格式无效。'); }
    const list = body?.data || body;
    if (!Array.isArray(list)) throw new ChatStreamError('protocol_error', 'OpenCode 最终回复格式无效。');
    controller.signal.throwIfAborted();
    if (state.version !== beforeVersion) return false; // A concurrent SSE event is fresher than this HTTP snapshot.
    const matched = state.reconcile(list); publish(); return matched;
  };
  const subscribe = async () => {
    const response = await fetch(`${url}/event`, { headers: { ...headers, Accept: 'text/event-stream' }, signal: controller.signal });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) {
      await response.body?.cancel();
      throw new ChatStreamError(response.status === 401 || response.status === 403 ? 'auth_error' : 'subscription_error', `OpenCode 事件流不可用（${response.status}）。`);
    }
    return response;
  };
  touch();
  try {
    controller.signal.throwIfAborted(); status('connecting', '正在连接');
    firstResponse = await subscribe();
    onEvent('ready', { sessionId }); status('thinking', '正在思考');
    pump = (async () => {
      let response = firstResponse;
      for (let reconnects = 0; ; reconnects++) {
        try {
          for await (const event of readEventStream(response.body)) {
            if (state.apply(event)) {
              clearTimeout(reconnectTimer);
              if (publish().terminal) clearTimeout(inactivity); else touch();
            }
          }
        } catch (error) {
          if (controller.signal.aborted || error instanceof ChatStreamError) throw error;
          // A broken TCP stream is recoverable; malformed protocol/model failures are not.
        }
        if (controller.signal.aborted || completed) return;
        if (!posted || reconnects >= maxReconnects) throw new ChatStreamError('stream_disconnected', '生成连接已断开，已保留收到的内容。请重试。');
        let recovered = false;
        try { recovered = await reconcile(); }
        catch (error) { if (controller.signal.aborted || error.code === 'auth_error' || error.code === 'model_error') throw error; }
        if (recovered && state.snapshot().terminal) return;
        status('connecting', '连接中断，正在恢复');
        clearTimeout(reconnectTimer);
        if (!recovered) reconnectTimer = setTimeout(() => controller.abort(new ChatStreamError('stream_disconnected', '生成连接已断开，恢复连接超时，已保留收到的内容。请重试。')), reconnectTimeoutMs);
        await delay(100 * (reconnects + 1), controller.signal);
        response = await subscribe();
        if (recovered) status('thinking', '已恢复连接，正在继续');
      }
    })().catch(error => { transportFailure = error; });
    controller.signal.throwIfAborted();
    posted = true;
    const accepted = await fetch(`${url}/session/${encodeURIComponent(sessionId)}/prompt_async`, {
      method: 'POST', headers, signal: controller.signal,
      body: JSON.stringify({ messageID: userId, agent: 'bh-rongrong', ...(system ? { system } : {}), parts: [{ type: 'text', text }] }),
    });
    if (!accepted.ok) { await accepted.body?.cancel(); throw new ChatStreamError(accepted.status === 401 || accepted.status === 403 ? 'auth_error' : 'prompt_rejected', `OpenCode 未受理消息（${accepted.status}）。`); }
    await accepted.body?.cancel();
    let terminalSince = 0, previousFinal = null, stableFinals = 0, lastReconcileError = null;
    while (true) {
      controller.signal.throwIfAborted();
      if (transportFailure) throw transportFailure;
      const snapshot = publish();
      if (snapshot.terminal) {
        clearTimeout(inactivity);
        if (!terminalSince) terminalSince = Date.now();
        let checked;
        try { checked = await reconcile(); }
        catch (error) {
          if (controller.signal.aborted) throw controller.signal.reason;
          if (error.code === 'auth_error' || error.code === 'model_error') throw error;
          lastReconcileError = error;
          checked = false;
        }
        const final = publish();
        if (!final.terminal) { terminalSince = 0; stableFinals = 0; previousFinal = null; touch(); }
        else {
          if (checked) { stableFinals = previousFinal === final.text ? stableFinals + 1 : 1; previousFinal = final.text; }
          if ((checked && stableFinals >= 2 && Date.now() - terminalSince >= finalizeGraceMs && final.text.trim()) || (checked === null && Date.now() - terminalSince >= reconcileTimeoutMs && final.text.trim())) {
            completed = true; return { reply: final.text, sessionId, status: 'done' };
          }
          if (Date.now() - terminalSince > reconcileTimeoutMs + 1200) {
            if (lastReconcileError) throw new ChatStreamError('reconcile_error', `最终回复未能核对完整，已保留收到的内容。${lastReconcileError.message || ''}`);
            if (!final.text.trim()) throw new ChatStreamError('empty_reply', '本轮没有返回可显示的正文，请重试。');
            throw new ChatStreamError('reconcile_error', '最终回复尚未完整落库，已保留收到的内容，请稍后查看。');
          }
        }
      } else { if (terminalSince) touch(); terminalSince = 0; stableFinals = 0; previousFinal = null; }
      await delay(100, controller.signal);
    }
  } catch (error) { failure = controller.signal.aborted ? controller.signal.reason : error; throw failure; }
  finally {
    clearTimeout(inactivity); clearTimeout(deadline); clearTimeout(reconnectTimer);
    signal?.removeEventListener('abort', abort);
    controller.abort();
    await pump;
    if (posted && !completed) {
      const confirmed = await confirmOpencodeAbort(url, sessionId);
      if (!confirmed) {
        const error = new ChatStreamError('cancel_unconfirmed', '停止请求尚未得到 OpenCode 确认，请重试停止，确认前不能开始下一轮。');
        error.abortConfirmed = false; error.sessionId = sessionId; error.cause = failure;
        throw error;
      }
    }
  }
}
