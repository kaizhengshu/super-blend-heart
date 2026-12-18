/** A disconnected viewer leaves the turn running. All viewers see one canonical snapshot. */
export function createRongrongChatHub({ run, cancel, now = Date.now, retentionMs = 15 * 60000 }) {
  const roots = new Map();
  const copy = (turn) => ({ requestId: turn.requestId, message: turn.message, reply: turn.reply,
    sessionId: turn.sessionId, status: turn.status, phase: turn.phase, activities: [...turn.activities.values()],
    startedAt: turn.startedAt, finishedAt: turn.finishedAt, seq: turn.seq, error: turn.error, code: turn.code });
  function bucket(root) {
    if (!roots.has(root)) roots.set(root, new Map());
    const turns = roots.get(root);
    for (const [id, turn] of turns) if (turn.status !== 'running' && now() - turn.finishedAt > retentionMs) turns.delete(id);
    const terminal = [...turns.values()].filter(x => x.status !== 'running');
    while (terminal.length > 20) turns.delete(terminal.shift().requestId);
    return turns;
  }
  function publish(turn, type, data) {
    const event = { ...data, requestId: turn.requestId, seq: ++turn.seq };
    for (const listener of [...turn.listeners]) {
      try { listener(type, event); } catch { turn.listeners.delete(listener); }
    }
  }
  function event(turn, type, data = {}) {
    if (turn.status !== 'running') return;
    if (type === 'delta') turn.reply = String(data.text || '');
    if (type === 'ready') turn.sessionId = data.sessionId || turn.sessionId;
    if (type === 'status') turn.phase = data.phase || turn.phase;
    if (type === 'activity' && data.id) turn.activities.set(data.id, { id: data.id, name: data.name, title: data.title, status: data.status });
    publish(turn, type, data);
  }
  function replay(turn, listener) {
    const data = copy(turn);
    listener('start', { requestId: turn.requestId, seq: turn.seq, resumed: true });
    if (data.sessionId) listener('ready', { requestId: turn.requestId, seq: turn.seq, sessionId: data.sessionId });
    listener('status', { requestId: turn.requestId, seq: turn.seq, phase: data.phase });
    for (const activity of data.activities) listener('activity', { ...activity, requestId: turn.requestId, seq: turn.seq });
    if (data.reply) listener('delta', { requestId: turn.requestId, seq: turn.seq, text: data.reply });
    if (data.status === 'error') listener('error', { requestId: turn.requestId, seq: turn.seq, message: data.error, code: data.code, reply: data.reply });
    else if (data.status !== 'running') listener('done', { ...data });
  }
  return {
    start(root, { requestId, message }) {
      const text = String(message || '').trim();
      if (!text || text.length > 20000) throw Object.assign(new Error('消息须为1—20000字。'), { status: 400 });
      if (typeof requestId !== 'string' || !/^[\w-]{1,100}$/.test(requestId)) throw Object.assign(new Error('无效的请求编号。'), { status: 400 });
      const turns = bucket(root), existing = turns.get(requestId);
      if (existing) {
        if (existing.message !== text) throw Object.assign(new Error('同一请求编号不能发送不同消息。'), { status: 409 });
        return copy(existing);
      }
      if ([...turns.values()].some(x => x.status === 'running')) throw Object.assign(new Error('融融正在处理上一条消息，请先停止或等待。'), { status: 409 });
      const controller = new AbortController();
      const turn = { requestId, message: text, reply: '', sessionId: null, status: 'running', phase: 'connecting', activities: new Map(), startedAt: now(), finishedAt: null, seq: 0, error: '', code: '', controller, listeners: new Set() };
      turns.set(requestId, turn);
      // Microtask lets the first subscriber attach before even a local command completes.
      turn.finished = Promise.resolve().then(() => {
        if (turn.controller.signal.aborted) throw turn.controller.signal.reason;
        turn.started = true;
        return run(root, text, { requestId, signal: controller.signal, onEvent: (type, data) => event(turn, type, data) });
      })
        .then(result => {
          turn.reply = result?.reply ?? turn.reply;
          turn.sessionId = result?.sessionId ?? turn.sessionId;
          turn.status = controller.signal.aborted || result?.status === 'cancelled' ? 'cancelled' : 'done';
          turn.finishedAt = now();
          publish(turn, 'done', copy(turn));
        }, error => {
          if (error?.code === 'cancel_unconfirmed') {
            turn.error = String(error.message || '停止回复尚未得到确认');
            turn.code = 'cancel_unconfirmed';
            turn.phase = 'cancelling';
            turn.needsAbortConfirmation = true;
            publish(turn, 'status', { phase: 'cancelling', text: turn.error });
            return;
          }
          turn.status = controller.signal.aborted ? 'cancelled' : 'error';
          turn.error = String(error?.message || error || '生成连接中断');
          turn.code = String(error?.code || 'generation_failed');
          turn.finishedAt = now();
          publish(turn, turn.status === 'cancelled' ? 'done' : 'error', turn.status === 'cancelled' ? copy(turn) : { message: turn.error, code: turn.code, reply: turn.reply });
        }).finally(() => { if (turn.status !== 'running') turn.listeners.clear(); });
      return copy(turn);
    },
    get(root, requestId) { const turn = bucket(root).get(requestId); return turn ? copy(turn) : null; },
    snapshot(root) {
      const turns = [...bucket(root).values()];
      const turn = turns.find(x => x.status === 'running') || turns.at(-1);
      return turn ? { ...copy(turn), busy: turn.status === 'running' } : { busy: false, requestId: null, reply: '', activities: [] };
    },
    clear(root) {
      if ([...bucket(root).values()].some(x => x.status === 'running')) throw Object.assign(new Error('请先确认当前回复已经停止。'), { status: 409 });
      roots.delete(root);
    },
    subscribe(root, requestId, listener) {
      const turn = bucket(root).get(requestId);
      if (!turn) throw Object.assign(new Error('此轮对话已不在恢复窗口，请重新同步聊天记录。'), { status: 404 });
      if (turn.status === 'running') turn.listeners.add(listener);
      replay(turn, listener);
      return () => turn.listeners.delete(listener);
    },
    async cancel(root, requestId) {
      const turn = bucket(root).get(requestId);
      if (!turn || turn.status !== 'running') return { ok: true, cancelled: false, requestId };
      // A pre-start cancellation cannot have reached the model. Once started, upstream must confirm.
      if (!turn.started) turn.controller.abort(new DOMException('已停止回复', 'AbortError'));
      const result = turn.started ? await cancel(root, requestId) : { ok: true, cancelled: true };
      if (turn.status !== 'running') return { ...result, requestId, status: turn.status, reply: turn.reply };
      if (result?.ok === false || (turn.started && result?.cancelled === false)) throw Object.assign(new Error('停止回复尚未得到确认，请重试。'), { status: 503 });
      turn.controller.abort(new DOMException('已停止回复', 'AbortError'));
      await turn.finished;
      if (turn.needsAbortConfirmation) {
        turn.needsAbortConfirmation = false; turn.status = 'cancelled'; turn.finishedAt = now();
        publish(turn, 'done', copy(turn)); turn.listeners.clear();
      }
      return { ...result, ok: true, cancelled: true, requestId, status: turn.status, reply: turn.reply };
    },
  };
}
