import { computed, ref, shallowRef } from "vue";
import { chatRequest, subscribeChat } from "./chatTransport.js";

// One shared conversation for the full page and the floating companion.
const log = shallowRef([]);
const sending = ref(false);
const busy = ref(false);
const cancelling = ref(false);
const connection = ref("idle");
const phase = ref("idle");
const statusText = ref("");
const syncError = ref("");
const activeRequestId = ref(null);
const thinking = computed(() => busy.value || sending.value || cancelling.value);
let active = null;
let watchers = 0;
let watchTimer;
let hydration;
let revision = 0;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const timestamp = (value) => typeof value === "number" ? value : new Date(value || 0).getTime();
function updateRow(turn, fields) {
  log.value = log.value.map((row) => row.id === turn.rowId ? { ...row, ...fields } : row);
}
function flush(turn) {
  clearTimeout(turn.paintTimer);
  turn.paintTimer = null;
  if (!turn.patch) return;
  updateRow(turn, turn.patch);
  turn.patch = null;
}
function paint(turn, fields) {
  turn.patch = { ...turn.patch, ...fields };
  // The first real content is immediate; later chunks batch into at most 30 paints/s.
  if (!turn.hasPainted && fields.text) { turn.hasPainted = true; flush(turn); }
  else turn.paintTimer ||= setTimeout(() => flush(turn), 32);
}
let rememberedTurn = null;
function remember(turn) {
  rememberedTurn = turn ? {requestId:turn.requestId,message:turn.message,startedAt:turn.startedAt} : null;
  try { sessionStorage.removeItem("bh-rongrong-active-turn"); } catch { /* The server owns persisted recovery. */ }
}
function remembered() { return rememberedTurn; }
function historyRows(messages) {
  const rows = (Array.isArray(messages) ? messages : []).map((row, index) => ({ ...row, id: row.id || `history-${row.role}-${row.time || 0}-${index}` }));
  // Persisted request time can predate OpenCode acceptance. Parent ownership beats wall-clock order.
  const users = new Set(rows.filter(row => row.role === "user" && row.requestId).map(row => row.requestId));
  const deferred = new Map();
  const seen = new Set();
  const ordered = [];
  for (const row of rows) {
    if (row.role !== "user" && users.has(row.requestId) && !seen.has(row.requestId)) {
      if (!deferred.has(row.requestId)) deferred.set(row.requestId, []);
      deferred.get(row.requestId).push(row);
      continue;
    }
    ordered.push(row);
    if (row.role === "user" && row.requestId) {
      seen.add(row.requestId);
      ordered.push(...(deferred.get(row.requestId) || []));
      deferred.delete(row.requestId);
    }
  }
  return ordered;
}
function makeTurn(requestId, message, snapshot = {}) {
  const turn = { requestId, message, rowId: `reply-${requestId}`, userRowId: `user-${requestId}`, startedAt: timestamp(snapshot.startedAt) || Date.now(), reply: snapshot.reply || "", activities: snapshot.activities || [], controller: new AbortController(), patch: null, paintTimer: null, hasPainted: false, attempts: 0, recoveryPaused: false };
  active = turn;
  activeRequestId.value = requestId;
  sending.value = true;
  busy.value = true;
  phase.value = snapshot.phase || "connecting";
  statusText.value = snapshot.statusText || "正在连接融融…";
  connection.value = "connecting";
  syncError.value = "";
  const rows = [...log.value];
  if (message && !rows.some((row) => row.role === "user" && (row.requestId === requestId || row.text === message && timestamp(row.time) >= turn.startedAt - 3000))) rows.push({ id: turn.userRowId, requestId, role: "user", text: message, time: turn.startedAt });
  // A snapshot can already contain the current assistant; use the live row once.
  const existing = rows.findIndex((row) => row.role !== "user" && row.requestId === requestId);
  const row = { id: turn.rowId, requestId, role: "rongrong", text: turn.reply, userText: message, time: turn.startedAt, startedAt: turn.startedAt, status: "streaming", streaming: true, phase: phase.value, statusText: statusText.value, activities: turn.activities };
  if (existing >= 0) rows.splice(existing, 1, row); else rows.push(row);
  log.value = rows;
  remember(turn);
  return turn;
}
function finish(turn, type, data = {}) {
  if (active !== turn) return;
  flush(turn);
  clearTimeout(turn.cancelTimer);
  const text = typeof data.reply === "string" ? data.reply : turn.reply;
  const status = type === "error" ? "error" : data.status === "cancelled" ? "cancelled" : "done";
  updateRow(turn, { text, status, streaming: false, phase: "", statusText: "", activities: turn.activities, error: status === "error" ? data.message || "这次回复未完成，已保留收到的内容。" : "" });
  active = null;
  activeRequestId.value = null;
  sending.value = false;
  busy.value = false;
  cancelling.value = false;
  connection.value = "idle";
  phase.value = "idle";
  statusText.value = "";
  syncError.value = "";
  remember(null);
  turn.controller.abort();
}
function eventFor(turn, type, data) {
  if (active !== turn || data.requestId && data.requestId !== turn.requestId) return;
  connection.value = "connected";
  syncError.value = "";
  if (type === "delta") {
    if (data.text !== turn.reply) turn.attempts = 0;
    turn.reply = String(data.text ?? "");
    phase.value = "responding";
    statusText.value = "正在回复…";
    paint(turn, { text: turn.reply, phase: phase.value, statusText: statusText.value });
  } else if (type === "status") {
    phase.value = data.phase || "thinking";
    statusText.value = data.text || "正在处理…";
    paint(turn, { phase: phase.value, statusText: statusText.value });
  } else if (type === "activity") {
    const index = turn.activities.findIndex((item) => item.id === data.id);
    const activity = { id: data.id || `tool-${turn.activities.length}`, name: data.name || "工具", title: data.title || data.name || "正在使用工具", status: data.status || "running" };
    turn.activities = index < 0 ? [...turn.activities, activity].slice(-40) : turn.activities.map((item, at) => at === index ? activity : item);
    if (activity.status === "running") { phase.value = "working"; statusText.value = activity.title; }
    paint(turn, { activities: turn.activities, phase: phase.value, statusText: statusText.value });
  } else if (type === "ready") {
    phase.value = "thinking";
    statusText.value = "正在思考…";
    paint(turn, { phase: phase.value, statusText: statusText.value });
  } else if (type === "done" || type === "error") finish(turn, type, data);
}

async function reconcile(turn, knownSnapshot) {
  const snapshot = knownSnapshot || await chatRequest();
  if (active !== turn) return "finished";
  if (snapshot.busy) {
    if (snapshot.requestId && snapshot.requestId !== turn.requestId) {
      finish(turn, "error", { message: "另一个页面正在进行新的对话，已切换到当前会话。" });
      adopt(snapshot);
      return "finished";
    }
    if (typeof snapshot.reply === "string" && snapshot.reply.length >= turn.reply.length) { turn.reply = snapshot.reply; paint(turn, { text: turn.reply }); }
    return "continue";
  }
  if (snapshot.requestId === turn.requestId && ["done", "cancelled", "error"].includes(snapshot.status)) {
    finish(turn, snapshot.status === "error" ? "error" : "done", { reply: snapshot.reply, status: snapshot.status, message: snapshot.error });
    return "finished";
  }
  const rows = historyRows(snapshot.messages);
  const row = rows.findLast((item) => item.role !== "user" && item.requestId === turn.requestId);
  const userIndex = rows.findLastIndex((item) => item.role === "user" && item.text === turn.message && timestamp(item.time) >= turn.startedAt - 3000);
  const reply = row || (userIndex >= 0 ? rows.slice(userIndex + 1).find((item) => item.role !== "user") : null);
  if (reply?.text || reply?.status === "cancelled") finish(turn, reply.status === "error" ? "error" : "done", { reply: reply.text, status: reply.status, message: reply.error });
  else finish(turn, "error", { message: "服务已结束这次对话，尚未收到完整回复。已保留现有内容，可以重试。" });
  return "finished";
}
async function connect(turn, initial) {
  let first = initial;
  while (active === turn) {
    try {
      const terminal = await subscribeChat({ requestId: turn.requestId, message: turn.message, resume: !first, signal: turn.controller.signal, onEvent: (type, data) => eventFor(turn, type, data) });
      if (active === turn) finish(turn, terminal.type, terminal.data);
      return terminal;
    } catch (error) {
      if (active !== turn || turn.controller.signal.aborted) return;
      const wasInitial = first;
      first = false; // Never POST the same prompt as part of automatic recovery.
      if (wasInitial && error.status && error.status < 500 && ![408, 409, 429].includes(error.status)) {
        finish(turn, "error", { message: error.message }); return;
      }
      connection.value = "reconnecting";
      statusText.value = "连接中断，正在恢复这次回复…";
      paint(turn, { statusText: statusText.value });
      turn.attempts++;
      try { if (await reconcile(turn) === "finished") return; }
      catch (cause) { syncError.value = cause.message || "暂时无法确认服务状态"; }
      if (active !== turn) return;
      if (error.retryable === false) {
        turn.recoveryPaused = true;
        connection.value = "offline";
        statusText.value = "恢复连接遇到问题，请重新连接或停止本次回复。";
        syncError.value = error.message;
        flush(turn);
        updateRow(turn, { statusText: statusText.value });
        return;
      }
      if (turn.attempts >= 3) { connection.value = "offline"; statusText.value = "正在等待连接恢复，已收到的内容会保留。"; paint(turn, { statusText: statusText.value }); }
      await wait(Math.min(1000 * 2 ** Math.min(turn.attempts, 4), 10000));
    }
  }
}
function adopt(snapshot) {
  const saved = remembered();
  const message = snapshot.userText || snapshot.message || (saved?.requestId === snapshot.requestId ? saved.message : "") || [...log.value].reverse().find((row) => row.role === "user")?.text || "";
  const turn = makeTurn(snapshot.requestId, message, snapshot);
  turn.promise = connect(turn, false);
}
async function pullLive(manual = false) {
  if (hydration) return hydration;
  if (active && connection.value === "connected" && !manual) return;
  const expectedRevision = revision;
  hydration = (async () => {
    try {
      const snapshot = await chatRequest();
      if (expectedRevision !== revision) return;
      if (!active?.recoveryPaused) syncError.value = "";
      if (active) {
        if (snapshot.busy === false || snapshot.requestId && snapshot.requestId !== active.requestId) { await reconcile(active, snapshot); return; }
        if (manual && active.recoveryPaused) { const turn = active; turn.recoveryPaused = false; turn.promise = connect(turn, false); }
        return; // Only the current subscription/recovery may advance this turn.
      }
      if (Array.isArray(snapshot.messages)) log.value = historyRows(snapshot.messages);
      if (snapshot.busy && snapshot.requestId) adopt(snapshot);
      else { busy.value = Boolean(snapshot.busy); activeRequestId.value = snapshot.requestId || null; }
    } catch (error) { syncError.value = error.message || "暂时无法读取聊天记录。"; }
    finally { hydration = null; }
  })();
  return hydration;
}
function onVisible() { if (!document.hidden) void pullLive(); }
function onOnline() { void pullLive(); }

export function useSharedRongrongChat() {
  function startWatch() {
    watchers++;
    if (watchers === 1) {
      watchTimer = setInterval(() => { if (!document.hidden) void pullLive(); }, 6000);
      document.addEventListener("visibilitychange", onVisible);
      window.addEventListener("online", onOnline);
    }
    void pullLive();
  }
  function stopWatch() {
    watchers = Math.max(0, watchers - 1);
    if (!watchers) { clearInterval(watchTimer); document.removeEventListener("visibilitychange", onVisible); window.removeEventListener("online", onOnline); }
  }
  async function send(value) {
    const message = String(value || "").trim();
    if (!message || thinking.value) return false;
    revision++;
    const turn = makeTurn(crypto.randomUUID(), message);
    turn.promise = connect(turn, true);
    await turn.promise;
    return true;
  }
  async function cancel() {
    if (!thinking.value || cancelling.value) return false;
    const turn = active;
    const requestId = turn?.requestId || activeRequestId.value;
    if (!requestId) { syncError.value = "暂时无法确认正在执行的回合，请重新连接后停止。"; return false; }
    cancelling.value = true;
    statusText.value = "正在请求停止，等待服务确认…";
    if (turn) { flush(turn); updateRow(turn, { statusText: statusText.value }); }
    try {
      await chatRequest("/cancel", { method: "POST", body: { requestId } });
      if (turn && active === turn) await reconcile(turn);
      else if (!turn) await pullLive();
      if (active === turn && turn) {
        turn.cancelTimer = setTimeout(() => {
          if (active === turn) { cancelling.value = false; statusText.value = "停止尚未确认，可以再次请求停止。"; updateRow(turn, { statusText: statusText.value }); }
        }, 10000);
      } else cancelling.value = false;
      return !thinking.value;
    } catch (error) {
      cancelling.value = false;
      syncError.value = `停止尚未确认：${error.message}`;
      if (turn && active === turn) updateRow(turn, { statusText: "停止失败，服务可能仍在生成。可以再次停止。" });
      return false;
    }
  }
  async function clear() {
    if (thinking.value) await cancel();
    if (thinking.value) throw new Error("请等待本次回复停止后再清空聊天。");
    await chatRequest("", { method: "DELETE", body: {} });
    revision++;
    log.value = [];
    syncError.value = "";
    remember(null);
  }
  return { log, sending, busy, thinking, cancelling, connection, phase, statusText, syncError, activeRequestId, send, retry: send, cancel, clear, hydrate: () => pullLive(true), startWatch, stopWatch };
}
