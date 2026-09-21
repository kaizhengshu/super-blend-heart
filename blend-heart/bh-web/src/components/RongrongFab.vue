<script setup>
import { onMounted, onUnmounted, ref, watch, nextTick } from "vue";
import { useRouter } from "vue-router";
import { getRuns } from "../api";
import { useRongrongChat } from "../composables/useRongrongChat.js";
import { useChatLogScroll } from "../composables/useChatLogScroll.js";
import ChatTranscript from "./ChatTranscript.vue";

const SIZE_KEY = "bh-rongrong-fab-size";
const router = useRouter();
const open = ref(false);
const pulse = ref(false);
const input = ref("");
const drawerW = ref(360);
const drawerH = ref(420);
const { log, thinking: sending, cancelling, send, cancel, hydrate, startWatch, stopWatch } = useRongrongChat();
const { logEl, scrollToLatest, onScroll } = useChatLogScroll(log, [open, sending]);

let timer = null;

async function refreshPulse() {
  try {
    const res = await getRuns();
    pulse.value = (res.runs || []).some((r) =>
      ["pending_supervisor", "needs_user"].includes(String(r.status)),
    );
  } catch {
    pulse.value = false;
  }
}

async function sendChat() {
  if (sending.value) return;
  const text = String(input.value || "").trim();
  if (!text) return;
  input.value = "";
  await send(text);
}

function goAssistant() {
  open.value = false;
  router.push("/agent/companion");
}

function clampSize(w, h) {
  const maxW = Math.max(280, window.innerWidth - 48);
  const maxH = Math.max(240, window.innerHeight - 120);
  return {
    w: Math.min(Math.max(280, w), maxW),
    h: Math.min(Math.max(280, h), maxH),
  };
}

function persistSize() {
  try {
    localStorage.setItem(
      SIZE_KEY,
      JSON.stringify({ w: drawerW.value, h: drawerH.value }),
    );
  } catch {
    /* ignore */
  }
}

function startResize(e) {
  e.preventDefault();
  e.stopPropagation();
  const startX = e.clientX;
  const startY = e.clientY;
  const startW = drawerW.value;
  const startH = drawerH.value;
  const onMove = (ev) => {
    const next = clampSize(startW + (startX - ev.clientX), startH + (startY - ev.clientY));
    drawerW.value = next.w;
    drawerH.value = next.h;
  };
  const onUp = () => {
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    persistSize();
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
}

onMounted(() => {
  try {
    const saved = JSON.parse(localStorage.getItem(SIZE_KEY) || "null");
    if (saved?.w && saved?.h) {
      const next = clampSize(Number(saved.w), Number(saved.h));
      drawerW.value = next.w;
      drawerH.value = next.h;
    }
  } catch {
    /* ignore */
  }
  refreshPulse();
  hydrate();
  timer = setInterval(refreshPulse, 30000);
});

let watching = false;
function watchChat(on) {
  if (on && !watching) {
    startWatch();
    watching = true;
  } else if (!on && watching) {
    stopWatch();
    watching = false;
  }
}

onUnmounted(() => {
  if (timer) clearInterval(timer);
  watchChat(false);
});

watch(open, async (v) => {
  if (!v) {
    watchChat(false);
    return;
  }
  watchChat(true);
  await hydrate();
  await nextTick();
  scrollToLatest();
});
</script>

<template>
  <div class="rr-fab-wrap">
    <button
      class="rr-fab"
      :class="{ pulse }"
      type="button"
      title="融融助手"
      @click="open = !open"
    >
      <img src="/agent/rongrong-avatar.png" alt="融融" />
    </button>
    <div
      v-if="open"
      class="rr-drawer"
      :style="{ width: drawerW + 'px', height: drawerH + 'px' }"
    >
      <button
        class="rr-resize"
        type="button"
        title="拖动调整大小"
        aria-label="拖动调整大小"
        @pointerdown="startResize"
      />
      <div class="rr-head">
        <img class="rr-head__avatar" src="/agent/rongrong-avatar.png" alt="" />
        <strong>融融</strong>
        <span v-if="sending" class="rr-head__status">思考中</span>
        <el-button link type="primary" @click="goAssistant">助手页</el-button>
      </div>
      <div ref="logEl" class="rr-log" @scroll.passive="onScroll">
        <ChatTranscript
          compact
          empty-text="问融融：底座怎么用、上次跑完没？"
          :messages="log"
          :thinking="sending"
        />
      </div>
      <el-input
        v-model="input"
        size="small"
        :placeholder="sending ? '正在生成，可点击取消' : '跟融融说一句'"
        @keyup.enter="sendChat"
      />
      <el-button
        type="primary"
        size="small"
        class="rr-send"
        :disabled="cancelling || (!sending && !input.trim())"
        @click="sending ? cancel() : sendChat()"
      >
        {{ cancelling ? "取消中…" : sending ? "取消" : "发送" }}
      </el-button>
    </div>
  </div>
</template>

<style scoped>
.rr-fab-wrap {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 2000;
}
.rr-fab {
  width: 60px;
  height: 60px;
  border-radius: 50%;
  border: 2px solid transparent;
  background: var(--bh-surface);
  border-color: var(--bh-cyan);
  padding: 0;
  overflow: hidden;
  cursor: pointer;
  box-shadow: var(--bh-shadow);
}
.rr-fab img {
  width: 118%;
  height: 118%;
  margin: -9%;
  object-fit: cover;
}
.rr-fab.pulse {
  animation: rr-pulse 1.6s ease-in-out infinite;
}
@keyframes rr-pulse {
  0%,
  100% {
    box-shadow: 0 0 0 4px rgba(14, 138, 150, 0.18), var(--bh-shadow);
  }
  50% {
    box-shadow: 0 0 0 10px rgba(14, 138, 150, 0.1), var(--bh-shadow);
  }
}
.rr-drawer {
  position: absolute;
  right: 0;
  bottom: 72px;
  display: flex;
  flex-direction: column;
  min-width: 280px;
  min-height: 280px;
  background: var(--bh-card);
  border: 1px solid var(--bh-line);
  border-radius: 18px;
  padding: 14px;
  box-shadow: var(--bh-shadow);
}
.rr-resize {
  position: absolute;
  top: 0;
  left: 0;
  width: 14px;
  height: 14px;
  padding: 0;
  border: 0;
  border-top-left-radius: 12px;
  cursor: nwse-resize;
  background:
    linear-gradient(135deg, transparent 40%, #94a3b8 40%, #94a3b8 50%, transparent 50%),
    linear-gradient(135deg, transparent 65%, #94a3b8 65%, #94a3b8 75%, transparent 75%);
}
.rr-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 10px;
  flex-shrink: 0;
}
.rr-head__avatar {
  width: 28px;
  height: 28px;
  object-fit: cover;
  border-radius: 50%;
}
.rr-head strong {
  font-size: 14px;
  letter-spacing: -0.02em;
}
.rr-head .el-button {
  margin-left: auto;
}
.rr-head__status {
  font-size: 12px;
  font-weight: 600;
  color: var(--bh-cyan-deep, #0e7490);
  letter-spacing: 0.04em;
}
.rr-log {
  flex: 1;
  min-height: 80px;
  overflow: auto;
  margin-bottom: 10px;
  padding: 8px;
  border-radius: 12px;
  background: var(--bh-paper);
}
.rr-send {
  margin-top: 8px;
  width: 100%;
}

@media (max-width: 640px) {
  .rr-fab-wrap { right: 12px; bottom: 12px; }
  .rr-drawer { right: -4px; min-width: min(280px, calc(100vw - 24px)); }
}
</style>
