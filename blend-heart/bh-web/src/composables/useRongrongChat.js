import { computed, ref } from "vue";
import { streamRongrongChat, cancelRongrongChat, clearRongrongChat, getRongrongChat } from "../api";

// The page and FAB share one turn. History never overwrites an active stream.
const log = ref([]);
const sending = ref(false);
const busy = ref(false);
const cancelling = ref(false);
const thinking = computed(() => sending.value || busy.value || cancelling.value);
let active = null;
let remoteRequestId = null;
let watchers = 0;
let timer = null;
let hydrating = false;
let revision = 0;
let keepLocal = false;

async function pullLive() {
  if (active || hydrating || keepLocal) return;
  const expectedRevision = revision;
  hydrating = true;
  try {
    const out = await getRongrongChat();
    if (active || expectedRevision !== revision) return;
    log.value = Array.isArray(out.messages) ? out.messages : [];
    busy.value = Boolean(out.busy);
    remoteRequestId = out.requestId;
  } catch {
    busy.value = false;
  } finally {
    hydrating = false;
  }
}

function updateRow(turn, fields) {
  log.value = log.value.map((row) => row.id === turn.rowId ? { ...row, ...fields } : row);
}

export function useRongrongChat() {
  function startWatch() {
    watchers++;
    void pullLive();
    timer ||= setInterval(() => { if (busy.value && !active) void pullLive(); }, 1500);
  }
  function stopWatch() {
    watchers = Math.max(0, watchers - 1);
    if (!watchers && timer) { clearInterval(timer); timer = null; }
  }
  async function send(text) {
    const message = String(text || "").trim();
    if (!message || thinking.value) return;
    revision++;
    keepLocal = true;
    const requestId = crypto.randomUUID();
    const turn = { requestId, rowId: `reply-${requestId}`, controller: new AbortController(), cancelled: false };
    active = turn;
    sending.value = true;
    log.value = [...log.value,
      { id: `user-${requestId}`, role: "user", text: message, time: Date.now() },
      { id: turn.rowId, role: "rongrong", text: "", status: "streaming", streaming: true }];
    try {
      const out = await streamRongrongChat(message, {
        requestId, signal: turn.controller.signal,
        onDelta: (text) => {
          if (active === turn && !turn.cancelled) updateRow(turn, { text });
        },
      });
      if (!turn.cancelled) updateRow(turn, { text: out.reply, status: out.status || "done", streaming: false });
    } catch (error) {
      updateRow(turn, turn.cancelled
        ? { status: "cancelled", streaming: false }
        : { status: "error", streaming: false, error: error.message || "生成连接已断开，请重试。" });
    } finally {
      if (active === turn) { active = null; sending.value = false; busy.value = false; }
    }
  }
  async function cancel() {
    if (!thinking.value || cancelling.value) return;
    const turn = active;
    revision++;
    cancelling.value = true;
    keepLocal = true;
    if (turn) {
      turn.cancelled = true;
      updateRow(turn, { status: "cancelled", streaming: false });
    }
    try {
      // Request IDs prevent delayed cancellation from aborting a later turn.
      await cancelRongrongChat(turn?.requestId || remoteRequestId);
    } catch (error) {
      if (turn) updateRow(turn, { error: `取消确认失败：${error.message}` });
    } finally {
      turn?.controller.abort();
      if (active === turn) active = null;
      sending.value = false;
      busy.value = false;
      cancelling.value = false;
    }
  }
  async function clear() {
    if (thinking.value) await cancel();
    await clearRongrongChat();
    revision++;
    log.value = [];
    busy.value = false;
    keepLocal = false;
  }
  return { log, sending, busy, thinking, cancelling, send, cancel, clear, hydrate: pullLive, startWatch, stopWatch };
}
