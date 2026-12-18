<script setup>
import { computed, onMounted, onUnmounted, ref } from "vue";
import { ElMessageBox } from "element-plus";
import { useRouter } from "vue-router";
import { handToWorkflow } from "../../workflows/handoff.js";
import { getHealth } from "../../api.js";
import ChatTranscript from "../../components/ChatTranscript.vue";
import { useRongrongChat } from "../../composables/useRongrongChat.js";
import { useChatLogScroll } from "../../composables/useChatLogScroll.js";
import RongrongPet from "./RongrongPet.vue";
import ToolboxDialog from "./toolbox/ToolboxDialog.vue";

const props = defineProps({ name: { type: String, default: "" } });
const emit = defineEmits(["memory", "commitment", "activity"]);
const input = ref("");
const composing = ref(false);
const hint = ref("");
const chatError = ref("");
const composer = ref(null);
const router = useRouter();
const toolbox = ref(null);
const { log, thinking, cancelling, connection, statusText, syncError, send, retry, cancel, clear, hydrate, startWatch, stopWatch } = useRongrongChat();
const { logEl, following, hasUnseen, onScroll, scrollToLatest } = useChatLogScroll(log, [thinking]);
async function handoff() {
  if (composing.value) return;
  try { await handToWorkflow(router, input.value, log.value); }
  catch (error) { chatError.value = error.message; }
}
const greeting = computed(() => props.name ? `${props.name}，今天先推进哪件事？` : "今天，先做成一件事。");

async function sendMessage(event) {
  if (composing.value || event?.isComposing || event?.keyCode === 229) return;
  const text = input.value.trim();
  if (!text || thinking.value) return;
  input.value = "";
  chatError.value = "";
  const pending = send(text);
  scrollToLatest();
  await pending;
  emit("activity");
}
function composerKeydown(event) {
  if (event.defaultPrevented || composing.value || event.isComposing || event.keyCode === 229) return;
  if (thinking.value && (event.key === 'Escape' || event.ctrlKey && event.key.toLowerCase() === 'g')) {
    event.preventDefault(); void cancel(); return;
  }
  if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !thinking.value) {
    event.preventDefault(); void sendMessage(event);
  }
}
function openToolbox(id) { return toolbox.value?.open(id); }
function openToolForm(kind) {
  if (kind === "memory") emit("memory");
  else if (["reminder", "research"].includes(kind)) emit("commitment", kind);
}
defineExpose({ openToolbox });
async function clearChat() {
  try { await ElMessageBox.confirm("清空当前聊天记录？个人记忆和委托会继续保留。", "清空聊天", { confirmButtonText: "清空", cancelButtonText: "保留", type: "warning" }); }
  catch { return; }
  try { await clear(); } catch (error) { chatError.value = error.message; }
}
onMounted(async () => {
  startWatch();
  try {
    const health = await getHealth();
    if (health.batch?.stub) hint.value = "当前为模拟模式。切换到实连后，融融才能与你对话和处理委托。";
    else if (!health.opencode?.ok) hint.value = "对话引擎尚未连接，请使用顶栏「开启链接」。个人空间仍可正常记录。";
  } catch { hint.value = "暂时无法连接对话服务，请稍后重试。"; }
  await hydrate();
  scrollToLatest();
});
onUnmounted(stopWatch);
</script>

<template>
  <section class="personal-chat" aria-label="与融融对话">
    <header class="personal-chat-head">
      <div class="personal-presence"><span :class="['presence-dot', { 'is-thinking': thinking }]" />{{ connection === 'reconnecting' || connection === 'offline' ? '正在恢复连接' : thinking ? statusText || '正在认真听你说' : '你的个人助手' }}</div>
      <button type="button" class="personal-link muted" :disabled="thinking" @click="clearChat">清空聊天</button>
    </header>
    <p v-if="hint" class="personal-inline-notice" role="status">{{ hint }}</p>
    <p v-if="chatError" class="personal-error" role="alert">{{ chatError }}</p>
    <p v-if="syncError || connection === 'offline'" class="personal-inline-notice" role="status">{{ syncError || statusText }} <button type="button" class="personal-link" @click="hydrate">重新连接</button></p>
    <slot name="chat-extra" />
    <div class="personal-chat-log">
    <div ref="logEl" class="personal-chat-scroll" tabindex="0" aria-label="对话记录" @scroll.passive="onScroll">
      <div v-if="!log.length && !thinking" class="personal-welcome">
        <RongrongPet :size="128" interactive class="personal-welcome-pet" @press="openToolbox()" />
        <h1>{{ greeting }}</h1>
        <p>把想做的事交代给我，或打开宝箱，<br />看重点、找成果、准备下一步。</p>
        <div class="personal-starters">
          <button type="button" @click="openToolbox('today')"><strong>看看今日重点</strong><span>到期安排和需要留意的事项</span></button>
          <button type="button" @click="emit('commitment', 'research')"><strong>交给融融</strong><span>整理资料，准备一份可用的成果</span></button>
          <button type="button" @click="emit('memory')"><strong>认识一下我</strong><span>让之后的每一次对话更懂你</span></button>
        </div>
      </div>
      <ChatTranscript v-else :messages="log" :thinking="thinking" :connection="connection" :cancelling="cancelling" @retry="retry" />
    </div>
    <button v-if="!following && log.length" type="button" class="personal-chat-latest" aria-label="回到最新消息" @click="scrollToLatest"><span v-if="hasUnseen">有新内容 · </span>回到最新 <span aria-hidden="true">↓</span></button>
    </div>
    <div class="personal-chat-bottom">
      <div class="personal-toolbox-bar" aria-label="融融宝箱快捷操作">
        <button type="button" class="personal-toolbox-opener" aria-haspopup="dialog" @click="openToolbox()"><RongrongPet appearance="toolbox" :size="25" state="idle" />融融宝箱</button>
        <button type="button" @click="openToolbox('today')">今日重点</button>
        <button type="button" @click="openToolbox('attention')">待我处理</button>
        <button type="button" @click="openToolbox('work-summary')">工作小结</button>
        <button v-if="input.trim() || log.some(row => row.role === 'user' && row.text?.trim())" type="button" :title="input.trim() ? '仅带入当前输入，先预览再决定' : '仅带入你最近一条消息，先预览再决定'" @click="handoff">交给智能编排</button>
      </div>
      <form class="personal-composer" @submit.prevent="thinking ? cancel() : sendMessage()">
        <el-input ref="composer" v-model="input" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" maxlength="20000" aria-label="给融融的消息" :placeholder="thinking ? '可以先写下一条消息，当前回复可随时停止' : '跟融融说说你的想法…'" @compositionstart="composing = true" @compositionend="composing = false" @keydown="composerKeydown" />
        <div class="personal-composer-foot"><span>{{ thinking ? 'Esc 停止回复' : 'Enter 发送 · Shift + Enter 换行' }}</span><button class="personal-button" :class="{ 'is-stop': thinking }" type="submit" :disabled="cancelling || (!thinking && !input.trim())">{{ cancelling ? '停止中…' : thinking ? '停止回复' : '发送' }}<span v-if="!thinking" aria-hidden="true">↑</span></button></div>
      </form>
      <p class="personal-chat-note">提醒、资料整理和工作跟进，都可以从一句话开始。</p>
    </div>
    <ToolboxDialog ref="toolbox" @form="openToolForm" />
  </section>
</template>

<style scoped>
.personal-chat-log { position: relative; display: flex; flex: 1; flex-direction: column; min-height: 0; }
.personal-chat-latest { position: absolute; z-index: 2; bottom: 12px; left: 50%; transform: translateX(-50%); max-width: calc(100% - 32px); padding: 7px 12px; border: 1px solid #d4e0d7; border-radius: 999px; color: #315f47; background: #fff; box-shadow: 0 3px 14px #243c3514; white-space: nowrap; font-size: 12px; cursor: pointer; }
.personal-chat-latest:focus-visible { outline: 2px solid #277969; outline-offset: 3px; }
.personal-toolbox-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 14px; margin-bottom: 10px; }
.personal-toolbox-bar button { display: inline-flex; align-items: center; gap: 5px; padding: 5px 0; border: 0; color: #486a59; background: transparent; font-size: 12px; line-height: 1.4; }
.personal-toolbox-bar button:hover { color: #1e5c50; text-decoration: underline; text-underline-offset: 3px; }
.personal-toolbox-opener { margin-right: auto; font-weight: 600 !important; }
@media (max-width: 400px) { .personal-toolbox-bar { column-gap: 10px; } .personal-toolbox-bar button { font-size: 11px; } }
</style>
