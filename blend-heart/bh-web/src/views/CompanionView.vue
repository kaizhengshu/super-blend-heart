<script setup>
import { ref, onMounted, onUnmounted } from "vue";
import { getHealth } from "../api";
import { companion as companionHelp } from "../copy/consoleHelp.js";
import ChatTranscript from "../components/ChatTranscript.vue";
import { useRongrongChat } from "../composables/useRongrongChat.js";
import { useChatLogScroll } from "../composables/useChatLogScroll.js";

const loading = ref(true);
const chatInput = ref("");
const chatHint = ref("");
const { log: chatLog, thinking: chatting, cancelling, send, cancel, clear, hydrate, startWatch, stopWatch } =
  useRongrongChat();
const { logEl, scrollToLatest, onScroll } = useChatLogScroll(chatLog, [chatting]);

async function load() {
  loading.value = true;
  try {
    try {
      const h = await getHealth();
      if (h.batch?.stub) {
        chatHint.value = "当前是模拟模式（BH_BATCH_STUB=1），融融无法连模型。请设 BH_BATCH_STUB=0（或不设）并重启控制台后再对话。";
      } else if (!h.opencode?.ok) {
        chatHint.value = "OpenCode 未连接。请点顶栏「开启链接」后再对话。";
      } else {
        chatHint.value = "";
      }
    } catch {
      chatHint.value = "控制台 API 不可达，暂时无法对话。";
    }
  } finally {
    await hydrate();
    loading.value = false;
    scrollToLatest();
  }
}

async function clearChat() {
  try {
    await ElMessageBox.confirm("确定清空全部聊天记录？此操作不可恢复。", "确认", { type: "warning" });
  } catch {
    return;
  }
  await clear();
  scrollToLatest();
}
async function sendChat() {
  if (chatting.value) return;
  const text = String(chatInput.value || "").trim();
  if (!text) return;
  chatInput.value = "";
  await send(text);
}

onMounted(() => {
  startWatch();
  void load();
});
onUnmounted(stopWatch);
</script>

<template>
  <div v-loading="loading" class="rr-page">
    <header class="rr-hero">
      <img class="rr-hero__avatar" src="/agent/rongrong-avatar.png" alt="" />
      <p class="rr-hero__copy">{{ companionHelp.intro }}</p>
      <el-button link type="danger" style="margin-left:auto" @click="clearChat">清空聊天</el-button>
    </header>
    <el-alert
      v-if="chatHint"
      type="warning"
      :closable="false"
      show-icon
      class="rr-hint"
    >
      {{ chatHint }}
    </el-alert>
    <div ref="logEl" class="rr-stage" @scroll.passive="onScroll">
      <ChatTranscript
        :messages="chatLog"
        :thinking="chatting"
        :empty-text="companionHelp.chatPlaceholder"
      />
    </div>
    <form class="rr-composer" :class="{ 'is-busy': chatting }" @submit.prevent="chatting ? cancel() : sendChat()">
      <el-input
        v-model="chatInput"
        type="textarea"
        :autosize="{ minRows: 1, maxRows: 4 }"
        :placeholder="chatting ? '正在生成，可点击取消' : '跟融融说一句，Ctrl+Enter 发送'"
        @keydown.ctrl.enter.prevent="sendChat"
      />
      <el-button :type="chatting ? 'danger' : 'primary'" native-type="submit" :disabled="cancelling || (!chatting && !chatInput.trim())">
        {{ cancelling ? "取消中…" : chatting ? "取消" : "发送" }}
      </el-button>
    </form>
  </div>
</template>

<style scoped>
.rr-page {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  gap: 8px;
}
.rr-hero {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 0;
  padding: 0 2px;
}
.rr-hero__avatar {
  width: 32px;
  height: 32px;
  flex: none;
  object-fit: cover;
  border-radius: 50%;
  background: #eef2ff;
}
.rr-hero__copy {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--bh-ink-soft);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.rr-hint {
  margin: 0;
}
.rr-hint :deep(.el-alert) {
  padding: 6px 10px;
}
.rr-stage {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 12px 6px;
  border-radius: 12px;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.7), rgba(255, 255, 255, 0.92)),
    radial-gradient(800px 200px at 50% 0%, rgba(34, 211, 238, 0.08), transparent 60%);
  border: 1px solid var(--bh-line);
}
.rr-composer {
  flex: none;
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 6px 8px 6px 10px;
  border-radius: 12px;
  background: var(--bh-card);
  border: 1px solid var(--bh-line);
}
.rr-composer :deep(.el-textarea) {
  flex: 1;
}
.rr-composer :deep(.el-textarea__inner) {
  box-shadow: none !important;
  padding: 6px 4px;
  font-size: 14px;
  line-height: 1.5;
  resize: none;
}
.rr-composer.is-busy {
  opacity: 0.92;
}
.rr-composer .el-button {
  flex: none;
  margin: 0;
  min-width: 88px;
}
</style>
