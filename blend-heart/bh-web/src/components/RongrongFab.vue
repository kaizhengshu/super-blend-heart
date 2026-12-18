<script setup>
import { computed, onMounted, onUnmounted, ref, watch, nextTick } from "vue";
import { useRouter } from "vue-router";
import { getRuns } from "../api";
import { readPreferences, savePreferences } from '../features/personal/preferencesApi.js';
import { useRongrongChat } from "../composables/useRongrongChat.js";
import { useChatLogScroll } from "../composables/useChatLogScroll.js";
import ChatTranscript from "./ChatTranscript.vue";
import RongrongPet from "../features/personal/RongrongPet.vue";
import { chatMood } from "../features/personal/chatMood.js";
import { personalApi } from "../features/personal/api.js";
import PetContextMenu from "../features/personal/PetContextMenu.vue";
import { openPersonalPanel } from "../features/personal/navigation.js";

import { petVisible, useFloatingPet } from "../features/personal/floatingPet.js";
import { ElMessage } from "element-plus";
function hidePet() { petVisible.value = false; ElMessage.info("已隐藏融融，可在融融 → 设置中重新显示"); }
const SIZE_KEY = "bh-rongrong-fab-size";
const router = useRouter();
const open = ref(false);
const petMenu = ref(null);
const pulse = ref(false);
const personalUnread = ref(0);
const input = ref("");
const drawerW = ref(360);
const drawerH = ref(420);
const { position, drawer, moving, start, move, finish, toggle } = useFloatingPet(open, drawerW, drawerH);
let disposed = false;
const { log, thinking: sending, cancelling, connection, phase, statusText, send, retry, cancel, hydrate, startWatch, stopWatch } = useRongrongChat();
const petMood = computed(() => chatMood({ thinking: sending.value, connection: connection.value, phase: phase.value }));
const { logEl, scrollToLatest, onScroll } = useChatLogScroll(log, [open, sending]);

let timer = null;

async function refreshPulse() {
  const [runs, personal] = await Promise.allSettled([getRuns(), personalApi.get()]);
  if (personal.status === "fulfilled") personalUnread.value = (personal.value.inbox || []).filter((item) => !item.readAt).length;
  pulse.value = personalUnread.value > 0 || runs.status === "fulfilled" && (runs.value.runs || []).some((run) => ["pending_supervisor", "needs_user"].includes(String(run.status)));
}

async function sendChat(event) {
  if (event?.isComposing || event?.keyCode === 229) return;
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
function goPanel(panel) { open.value = false; void openPersonalPanel(router, panel); }
function openPetMenu(event) { petMenu.value?.open(event, event.currentTarget); }
function petMenuKey(event) { if (event.key === "ContextMenu" || event.key === "F10" && event.shiftKey) openPetMenu(event); }

function clampSize(w, h) {
  const maxW = Math.max(280, window.innerWidth - 48);
  const maxH = Math.max(240, window.innerHeight - 120);
  return {
    w: Math.min(Math.max(280, w), maxW),
    h: Math.min(Math.max(280, h), maxH),
  };
}

function persistSize() {
  void savePreferences({fab:{ w:drawerW.value,h:drawerH.value }}).catch(()=>{});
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

onMounted(async () => {
  try {
    const preferences = await readPreferences();
    let saved = preferences.fab;
    if (!saved) {
      saved = JSON.parse(localStorage.getItem(SIZE_KEY) || "null");
      if (saved) { await savePreferences({fab:saved}); localStorage.removeItem(SIZE_KEY); }
    }
    if (saved?.w && saved?.h) {
      const next = clampSize(Number(saved.w), Number(saved.h));
      drawerW.value = next.w;
      drawerH.value = next.h;
    }
  } catch {
    /* ignore */
  }
  if (disposed) return;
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
  disposed = true;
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
  <div class="rr-fab-wrap" :style="position">
    <button
      class="rr-fab"
      :class="{ pulse, moving }"
      type="button"
      title="点击打开融融，拖动调整位置，右键可隐藏"
      aria-label="打开融融"
      :aria-expanded="open"
      @pointerdown="start" @pointermove="move" @pointerup="finish"
      @pointercancel="finish" @lostpointercapture="finish" @dragstart.prevent
      @click="toggle"
      @contextmenu="openPetMenu"
      @keydown="petMenuKey"
    >
      <RongrongPet :size="72" :state="petMood" />
      <span v-if="personalUnread" class="rr-fab__unread" :aria-label="`${personalUnread} 条个人消息未读`">{{ personalUnread > 99 ? '99+' : personalUnread }}</span>
    </button>
    <div
      v-if="open"
      class="rr-drawer"
      :style="drawer"
    >
      <button
        class="rr-resize"
        type="button"
        title="拖动调整大小"
        aria-label="拖动调整大小"
        @pointerdown="startResize"
      />
      <div class="rr-head">
        <RongrongPet :size="34" :state="petMood" />
        <strong>融融</strong>
        <span v-if="sending" class="rr-head__status" :title="statusText">{{ statusText || '正在处理…' }}</span>
        <el-button link type="primary" @click="goAssistant">助手页</el-button>
        <el-button link type="primary" @click="goPanel('settings')">设置</el-button>
        <el-button link aria-label="关闭融融对话" @click="open = false">关闭</el-button>
      </div>
      <div ref="logEl" class="rr-log" @scroll.passive="onScroll">
        <ChatTranscript
          compact
          empty-text="想聊聊，或者有件事想交给融融？"
          :messages="log"
          :thinking="sending"
          @retry="retry"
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
    <PetContextMenu ref="petMenu" toolbox floating @hide="hidePet" @toolbox="goPanel('toolbox')" />
  </div>
</template>

<style scoped>
.rr-fab-wrap {
  position: fixed;
  width: 72px; height: 72px;
  z-index: 2000;
}
.rr-fab {
  width: 72px;
  height: 72px;
  border-radius: 18px;
  border: 0;
  background: transparent;
  padding: 0;
  overflow: visible;
  cursor: grab; touch-action: none; user-select: none;
  box-shadow: none;
}
.rr-fab img {
  width: 118%;
  height: 118%;
  margin: -9%;
  object-fit: cover;
}
.rr-fab__unread { position: absolute; top: 0; right: 0; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px; background: #277969; color: #fff; font-size: 10px; line-height: 18px; border: 1px solid #fff; }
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
.rr-fab.moving { cursor: grabbing; }
.rr-drawer {
  position: fixed; box-sizing: border-box; z-index: 1; overflow: auto;
  display: flex;
  flex-direction: column;
  min-width: min(280px, calc(100vw - 24px));
  min-height: min(280px, calc(100dvh - 24px));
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

</style>
