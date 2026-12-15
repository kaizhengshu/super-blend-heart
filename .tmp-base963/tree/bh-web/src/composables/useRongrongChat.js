import { computed, ref } from "vue";
import { chatWithRongrong, clearRongrongChat, getRongrongChat } from "../api";

/** 全页对话与 FAB 共用，避免两套本地 log 对不上 */
const CHAT_TIMEOUT_MS = 60000;
const CHAT_TIMEOUT_TEXT = "回复超时（60 秒未收到回复），请再试一次。";

const log = ref([]);
const sending = ref(false);
const busy = ref(false);
const timedOut = ref(false);
const timeoutRow = ref(null);
const thinking = computed(() => sending.value || (busy.value && !timedOut.value));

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
  const base = hasUser || !lastLocalUser ? rows : [...rows, lastLocalUser];
  // 回复超时后：轮询不得把超时提示覆盖掉；服务端真正来了回复再恢复以服务端为准
  if (timedOut.value) {
    const lastUserIdx = hasUser ? rows.map((m) => m.role).lastIndexOf("user") : -1;
    const hasFreshReply =
      lastUserIdx >= 0 && rows.slice(lastUserIdx + 1).some((m) => m.role === "rongrong");
    if (hasFreshReply) {
      timedOut.value = false;
      timeoutRow.value = null;
    } else if (timeoutRow.value && !base.some((m) => m.text === timeoutRow.value.text)) {
      base.push(timeoutRow.value);
    }
  }
  log.value = base;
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
    timedOut.value = false;
    timeoutRow.value = null;
    log.value = [...log.value.filter((m) => !m.pending), { role: "user", text: t }];
    ensureLivePoll();
    void pullLive();
    const startedAt = Date.now();
    try {
      const out = await chatWithRongrong(t);
      // 后端一有回复就立刻展示，轮询只做后台同步，不再阻塞显示
      const reply = String(out.reply || "").trim();
      if (reply) {
        const live = log.value.filter((m) => !m.pending);
        if (!live.some((m) => m.role === "rongrong" && m.text === reply)) {
          log.value = [...live, { role: "rongrong", text: reply }];
        }
      }
      if (reply.includes("回复超时")) {
        // 后端 60s 未等到回复：停止思考、保留超时提示，等轮询拿到真回复再覆盖
        timedOut.value = true;
        timeoutRow.value = { role: "rongrong", text: reply };
        busy.value = false;
        return;
      }
      const deadline = startedAt + CHAT_TIMEOUT_MS;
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
    } catch (e) {
      const isTimeout = e?.name === "AbortError";
      const msg = isTimeout ? CHAT_TIMEOUT_TEXT : e.message || String(e);
      timedOut.value = isTimeout;
      timeoutRow.value = isTimeout ? { role: "rongrong", text: msg } : null;
      log.value = [...log.value.filter((m) => !m.pending), { role: "rongrong", text: msg }];
      busy.value = false;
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
  timedOut.value = false;
  timeoutRow.value = null;
}
return { log, sending, busy, thinking, send, clear, hydrate, startWatch, stopWatch };
}
