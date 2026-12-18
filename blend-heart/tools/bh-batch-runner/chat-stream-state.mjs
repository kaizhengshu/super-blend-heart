/** Pure reducer for one OpenCode user turn. Unknown parents/types stay private until identified. */
export class ChatStreamError extends Error {
  constructor(code, message) { super(message); this.name = 'ChatStreamError'; this.code = code; }
}
const terminalFinishes = new Set(['stop', 'length', 'content-filter', 'content_filter']);
function errorText(error) { return typeof error === 'string' ? error : error?.data?.message || error?.message || error?.name || '模型生成失败。'; }
function pendingMerge(snapshot, delta) {
  if (!delta) return snapshot;
  if (snapshot.endsWith(delta) || snapshot.startsWith(delta)) return snapshot;
  if (delta.startsWith(snapshot)) return delta;
  for (let i = Math.min(snapshot.length, delta.length); i > 0; i--) if (snapshot.endsWith(delta.slice(0, i))) return snapshot + delta.slice(i);
  return snapshot + delta;
}
export class ChatTurnState {
  constructor(sessionId, userId) {
    this.sessionId = sessionId; this.userId = userId;
    this.messages = new Map(); this.parts = new Map(); this.partSerial = 0;
    this.version = 0; this.idle = false; this.error = null;
  }
  acceptedIds() {
    const accepted = new Set(); let changed = true;
    while (changed) {
      changed = false;
      for (const [id, info] of this.messages) if (!accepted.has(id) && (info.parentID === this.userId || accepted.has(info.parentID))) { accepted.add(id); changed = true; }
    }
    return accepted;
  }
  belongs(properties) {
    const sid = properties.sessionID || properties.info?.sessionID || properties.part?.sessionID;
    return sid === this.sessionId;
  }
  apply(raw) {
    const event = raw.payload || raw, p = event.properties || {};
    if (!this.belongs(p)) return false;
    if (event.type === 'message.updated') {
      const info = p.info;
      if (info?.role !== 'assistant' || !info.id) return false;
      const prior = this.messages.get(info.id);
      this.messages.set(info.id, { ...prior, ...info, time: { ...prior?.time, ...info.time } });
      this.idle = false;
    } else if (event.type === 'message.part.updated') {
      const part = p.part;
      if (!part?.id || !part.messageID) return false;
      const prior = this.parts.get(part.id);
      let text = String(part.text || '');
      if (part.type === 'text' && prior) {
        if (!prior.type) text = pendingMerge(text, prior.text || '');
        else if ((prior.text || '').startsWith(text)) text = prior.text;
      }
      // Keep no tool inputs/outputs or reasoning body in the streaming state.
      this.parts.set(part.id, { id: part.id, messageID: part.messageID, sessionID: part.sessionID, type: part.type,
        text: part.type === 'text' ? text : '', synthetic: part.synthetic, ignored: part.ignored, time: part.time,
        tool: part.tool || part.name, state: part.type === 'tool' ? { status: part.state?.status } : undefined,
        finalOrder: prior?.finalOrder, serial: prior?.serial ?? this.partSerial++ });
    } else if (event.type === 'message.part.delta' && p.field === 'text') {
      if (!p.partID || !p.messageID) return false;
      const prior = this.parts.get(p.partID) || { id: p.partID, messageID: p.messageID, sessionID: p.sessionID, serial: this.partSerial++ };
      if (prior.type && prior.type !== 'text') return true;
      this.parts.set(p.partID, { ...prior, text: (prior.text || '') + String(p.delta || '') });
    } else if (event.type === 'message.part.removed') this.parts.delete(p.partID);
    else if (event.type === 'message.removed') {
      this.messages.delete(p.messageID);
      for (const [id, part] of this.parts) if (part.messageID === p.messageID) this.parts.delete(id);
    } else if (event.type === 'session.error') this.error = new ChatStreamError('model_error', errorText(p.error));
    else if (event.type === 'session.idle' || (event.type === 'session.status' && p.status?.type === 'idle')) this.idle = true;
    else if (event.type === 'session.status') this.idle = false;
    else return false;
    this.version++;
    return true;
  }
  reconcile(list) {
    if (!Array.isArray(list)) return false;
    let matched = false;
    for (const row of list) {
      const info = row.info || row.message?.info || row;
      if (info.role !== 'assistant' || info.sessionID !== this.sessionId || !info.id) continue;
      this.messages.set(info.id, { ...info });
    }
    const accepted = this.acceptedIds();
    for (const row of list) {
      const info = row.info || row.message?.info || row;
      if (!accepted.has(info.id)) continue;
      matched = true;
      const parts = row.parts || row.content || info.parts || [];
      const ids = new Set(parts.map(x => x.id));
      for (const [id, part] of this.parts) if (part.messageID === info.id && !ids.has(id)) this.parts.delete(id);
      parts.forEach((part, index) => { if (part.id) this.parts.set(part.id, { id: part.id, type: part.type, text: part.type === 'text' ? String(part.text || '') : '', synthetic: part.synthetic, ignored: part.ignored, time: part.time,
        tool: part.tool || part.name, state: part.type === 'tool' ? { status: part.state?.status } : undefined,
        sessionID: this.sessionId, messageID: info.id, finalOrder: index, serial: index }); });
    }
    if (matched) this.version++;
    return matched;
  }
  snapshot() {
    const accepted = this.acceptedIds();
    const messages = [...this.messages.values()].filter(x => accepted.has(x.id)).sort((a, b) => (Number(a.time?.created) - Number(b.time?.created)) || a.id.localeCompare(b.id));
    for (const message of messages) if (message.error) this.error = new ChatStreamError('model_error', errorText(message.error));
    const text = messages.map(message => [...this.parts.values()].filter(part => part.messageID === message.id && part.type === 'text' && !part.synthetic && !part.ignored)
      .sort((a, b) => (a.finalOrder != null && b.finalOrder != null ? a.finalOrder - b.finalOrder : a.id.localeCompare(b.id)))
      .map(part => String(part.text || '')).filter(Boolean).join('\n\n')).filter(Boolean).join('\n\n');
    const tools = [...this.parts.values()].filter(part => accepted.has(part.messageID) && part.type === 'tool').map(part => ({ id: part.id, name: String(part.tool || part.name || 'tool').slice(0, 80), status: ['pending', 'running', 'completed', 'error'].includes(part.state?.status) ? part.state.status : 'pending' }));
    const latest = messages.at(-1);
    const activeTools = tools.some(x => x.status === 'pending' || x.status === 'running');
    const terminal = Boolean(latest?.time?.completed && terminalFinishes.has(latest.finish) && !activeTools);
    const thinking = [...this.parts.values()].some(part => accepted.has(part.messageID) && part.type === 'reasoning' && !part.time?.end);
    return { text, tools, terminal, thinking, hasMessages: messages.length > 0, version: this.version, error: this.error };
  }
}
