import { computed, ref } from "vue";
import { chatWithRongrong, clearRongrongChat, getRongrongChat } from "../api";

/** 全页对话与 FAB 共用，避免两套本地 log 对不上 */
const log = ref([]);
const sending = ref(false);
const busy = ref(false);
const thinking = computed(() => sending.value || busy.value);

let hydrating = false;
let watchers = 0;
let liveTimer = null;

function stopLiveTimer() {
  if (liveTimer) {
    clearInterval(liveTimer);
    liveTimer = null;
  }
}

function ensureLivePoll() {
  if (liveTimer) return;
  liveTimer = setInterval(() => {
    void pullLive();
  }, 1500);
}

function maybeStopLivePoll() {
  if (watchers > 0 || sending.value) return;
  stopLiveTimer();
}

function applyServerMessages(serverMsgs) {
  const rows = (Array.isArray(serverMsgs) ? serverMsgs : []).filter((m) => !m.pending);
  if (!rows.length) return;
  const lastLocalUser = [...log.value].reverse().find((m) => m.role === "user" && !m.pending);
  const hasUser =
    lastLocalUser && rows.some((m) => m.role === "user" && m.text === lastLocalUser.text);
  log.value = hasUser || !lastLocalUser ? rows : [...rows, lastLocalUser];
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function pullLive() {
  try {
    const out = await getRongrongChat();
    if (Array.isArray(out.messages) && out.messages.length) {
      applyServerMessages(out.messages);
    }
    busy.value = Boolean(out.busy);
    return out;
  } catch {
    return { messages: log.value, busy: sending.value };
  }
}

export function useRongrongChat() {
  function startWatch() {
    watchers += 1;
    ensureLivePoll();
    void pullLive();
  }

  function stopWatch() {
    watchers = Math.max(0, watchers - 1);
    maybeStopLivePoll();
  }

  async function hydrate() {
    if (hydrating) return;
    hydrating = true;
    try {
      const out = await pullLive();
      if (Array.isArray(out.messages) && out.messages.length && !sending.value) {
        applyServerMessages(out.messages);
      }
    } catch {
      /* 保留已有本地 log */
    } finally {
      hydrating = false;
    }
  }

  /**
   * @param {string} text
   */
  async function send(text) {
    const t = String(text || "").trim();
    if (!t || sending.value) return;
    sending.value = true;
    busy.value = true;
    log.value = [...log.value.filter((m) => !m.pending), { role: "user", text: t }];
    ensureLivePoll();
    void pullLive();
    try {
      const out = await chatWithRongrong(t);
      const deadline = Date.now() + 90000;
      let lastSig = "";
      let stable = 0;
      while (Date.now() < deadline) {
        const live = await pullLive();
        const sig = JSON.stringify((live.messages || []).map((m) => `${m.role}:${m.text}`));
        if (live.busy) {
          lastSig = sig;
          stable = 0;
        } else if (sig === lastSig) {
          stable += 1;
          if (stable >= 2) break;
        } else {
          lastSig = sig;
          stable = 0;
        }
        await sleep(1500);
      }
      const live = log.value.filter((m) => !m.pending);
      const reply = String(out.reply || "").trim();
      if (reply && !live.some((m) => m.role === "rongrong" && m.text === reply)) {
        log.value = [...live, { role: "rongrong", text: reply }];
      }
    } catch (e) {
      const msg =
        e?.name === "AbortError"
          ? "这轮等太久了，请再试一次。"
          : e.message || String(e);
      log.value = [...log.value.filter((m) => !m.pending), { role: "rongrong", text: msg }];
    } finally {
      sending.value = false;
      maybeStopLivePoll();
    }
  }

  async function clear() {
  try {
    await clearRongrongChat();
  } catch {
    /* 后端清空失败也先清本地 */
  }
  log.value = [];
  busy.value = false;
}
return { log, sending, busy, thinking, send, clear, hydrate, startWatch, stopWatch };
}
