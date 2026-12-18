<script setup>
import { onUnmounted, ref, watch } from "vue";
import ChatMarkdown from "../features/personal/ChatMarkdown.vue";
import RongrongPet from "../features/personal/RongrongPet.vue";
import { chatMood } from "../features/personal/chatMood.js";

const props = defineProps({ messages: { type: Array, default: () => [] }, emptyText: { type: String, default: "" }, compact: Boolean, thinking: Boolean, connection: { type: String, default: 'idle' }, cancelling: Boolean });
const emit = defineEmits(["retry"]);
const copied = ref("");
const copyError = ref("");
const now = ref(Date.now());
let clock, copyTimer;
watch(() => props.thinking, (value) => {
  clearInterval(clock);
  if (value) { now.value = Date.now(); clock = setInterval(() => { now.value = Date.now(); }, 1000); }
}, { immediate: true });
onUnmounted(() => { clearInterval(clock); clearTimeout(copyTimer); });

function fmtTime(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
}
function elapsed(message) {
  const start = new Date(message.startedAt || message.time).getTime();
  const seconds = Number.isFinite(start) ? Math.max(0, Math.floor((now.value - start) / 1000)) : 0;
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}
function userText(message, index) { return message.userText || props.messages.slice(0, index).findLast((row) => row.role === "user")?.text || ""; }
async function copy(message, key) {
  try {
    await navigator.clipboard.writeText(message.text);
    copied.value = key;
    copyError.value = "";
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => { copied.value = ""; }, 1800);
  } catch { copyError.value = "复制未完成，请选中文字复制。"; }
}
const activityLabel = (status) => ({ pending: "准备中", running: "进行中", completed: "已完成", error: "未完成" })[status] || status;
const liveActivities = message => (message.activities || []).filter(item => ['pending', 'running'].includes(item.status));
const pastActivities = message => message.streaming ? (message.activities || []).filter(item => !['pending', 'running'].includes(item.status)) : message.activities || [];
function generationLabel(message) {
  if (props.cancelling) return '正在请求停止，等待确认…';
  if (props.connection === 'reconnecting') return '连接中断，正在接续这次回复…';
  if (props.connection === 'offline') return '等待连接恢复，已收到的内容会保留';
  return message.statusText || (message.text ? '正在回复…' : '正在思考…');
}
</script>

<template>
  <div v-if="!messages.length && !thinking" class="rr-empty" :class="{ compact }"><RongrongPet :size="64" /><p>{{ emptyText }}</p></div>
  <article v-for="(message, index) in messages" :key="message.id || index" class="rr-row" :class="[message.role === 'user' ? 'is-user' : 'is-rr', { compact, pending: message.pending }]" :aria-label="message.role === 'user' ? '你的消息' : '融融的回复'">
    <div class="rr-avatar" :class="{ 'rr-avatar--you': message.role === 'user' }" aria-hidden="true"><RongrongPet v-if="message.role !== 'user'" :size="32" :state="chatMood({ thinking: message.streaming, phase: message.phase })" /><span v-else>你</span></div>
    <div class="rr-message-content">
      <div class="rr-who">{{ message.role === 'user' ? '你' : '融融' }}<time v-if="message.time" class="rr-time">{{ fmtTime(message.time) }}</time></div>
      <div class="rr-bubble">
        <div v-if="message.role === 'user'" class="rr-user">{{ message.text }}</div>
        <template v-else>
          <div v-if="message.streaming && liveActivities(message).length" class="rr-active-tools" aria-label="正在使用的工具"><div v-for="item in liveActivities(message)" :key="item.id" class="rr-activity" :class="item.status"><span class="rr-stream-indicator" aria-hidden="true" /><span>{{ item.title || item.name }}</span><small>{{ activityLabel(item.status) }}</small></div></div>
          <div v-if="message.streaming && !message.text && !liveActivities(message).length" class="rr-generation rr-generation--waiting" role="status"><span class="rr-stream-indicator" aria-hidden="true" /><span>{{ generationLabel(message) }}</span><time aria-hidden="true">{{ elapsed(message) }}</time></div>
          <ChatMarkdown v-if="message.text" :text="message.text" :streaming="Boolean(message.streaming)" />
          <details v-if="pastActivities(message).length" class="rr-activities"><summary>处理过程<span>{{ pastActivities(message).length }} 项</span></summary><div data-scrollable class="rr-activities-list"><div v-for="item in pastActivities(message)" :key="item.id" class="rr-activity" :class="item.status"><span class="rr-activity-indicator" aria-hidden="true">{{ item.status === 'completed' ? '✓' : item.status === 'error' ? '!' : '·' }}</span><span>{{ item.title || item.name }}</span><small>{{ !message.streaming && ['pending', 'running'].includes(item.status) ? '未确认完成' : activityLabel(item.status) }}</small></div></div></details>
          <div v-if="message.streaming && (message.text || liveActivities(message).length)" class="rr-generation" role="status"><span class="rr-stream-indicator" aria-hidden="true" /><span>{{ generationLabel(message) }}</span><time aria-hidden="true">{{ elapsed(message) }}</time></div>
          <p v-else-if="message.status === 'cancelled'" class="rr-generation">回复已停止，已保留收到的内容。</p>
          <p v-if="message.error" class="rr-generation rr-generation--error" role="alert">{{ message.error }}</p>
          <div v-if="!message.streaming && (message.text || message.status === 'error' || message.status === 'cancelled')" class="rr-message-tools"><button v-if="message.text" type="button" :aria-label="copied === (message.id || index) ? '已复制回复' : '复制回复'" @click="copy(message, message.id || index)">{{ copied === (message.id || index) ? '已复制' : '复制' }}</button><button v-if="message.status === 'error' && userText(message, index)" type="button" :disabled="thinking" @click="emit('retry', userText(message, index))">重新提问</button><button v-if="message.status === 'cancelled'" type="button" :disabled="thinking" @click="emit('retry', '继续刚才被中断的回复。')">继续刚才的话题</button></div>
        </template>
      </div>
    </div>
  </article>
  <p v-if="copyError" class="rr-copy-error" role="status">{{ copyError }}</p>
  <div v-if="thinking && !messages.some(message => message.streaming)" class="rr-row is-rr thinking" :class="{ compact }"><div class="rr-avatar" aria-hidden="true"><RongrongPet :size="32" state="connecting" /></div><div class="rr-bubble"><div class="rr-generation" role="status"><span class="rr-stream-indicator" aria-hidden="true" />正在恢复本次回复…</div></div></div>
</template>

<style scoped>
.rr-row { display: flex; align-items: flex-start; gap: 10px; margin: 0 auto 24px; max-width: 760px; width: 100%; }
.rr-row.is-user { margin-left: auto; flex-direction: row-reverse; }
.rr-row.is-user:not(.compact) { width: fit-content; max-width: min(85%, 760px); margin-right: 0; }
.rr-row:not(.compact) .rr-avatar { display: none; }
.rr-row.compact { width: auto; gap: 7px; max-width: 97%; margin-bottom: 16px; }
.rr-avatar { flex: none; width: 32px; height: 32px; border-radius: 50%; background: transparent; overflow: visible; }
.rr-avatar img { width: 118%; height: 118%; margin: -9%; object-fit: cover; }
.rr-avatar--you { display: grid; place-items: center; background: var(--bh-cyan, #277969); color: #fff; font-size: 11px; }
.rr-message-content { min-width: 0; max-width: 100%; }
.is-rr .rr-message-content { flex: 1; }
.rr-who { font-size: 12px; color: var(--bh-ink-soft, #6c7c74); margin: 0 0 7px; display: flex; align-items: center; gap: 9px; line-height: 1.4; }
.rr-time { font-size: 11px; opacity: .75; }
.is-user .rr-who { justify-content: flex-end; }
.rr-bubble { min-width: 0; padding: 12px 15px; border: 1px solid var(--bh-line, #e2e9e3); border-radius: 2px 13px 13px; background: var(--bh-card, #fff); color: var(--bh-ink, #243c35); }
.is-rr:not(.compact) .rr-bubble { padding: 2px 0; border: 0; border-radius: 0; background: transparent; }
.is-user .rr-bubble { background: #edf1ee; border-color: transparent; border-radius: 12px; }
.rr-user { white-space: pre-wrap; font-size: 14px; line-height: 1.8; overflow-wrap: anywhere; }
.compact .rr-bubble { padding: 8px 10px; }
.compact .rr-user { font-size: 12px; }
.compact .rr-who { font-size: 10px; }
.compact .rr-time { font-size: 9px; }
.rr-generation { display: flex; align-items: center; gap: 7px; font-size: 11px; color: var(--bh-ink-soft, #6c7c74); margin: 8px 0 0; line-height: 1.7; }
.rr-generation:first-child { margin-top: 0; }
.rr-generation > time { margin-left: 4px; white-space: nowrap; opacity: .75; font-size: 11px; font-variant-numeric: tabular-nums; }
.rr-generation--waiting { min-height: 28px; }
.rr-generation--error { color: #a35f4d; display: block; }
.rr-stream-indicator { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--bh-cyan, #277969); flex: none; animation: rr-thinking 1.4s ease-in-out infinite; }
.rr-message-tools { display: flex; align-items: center; gap: 13px; margin-top: 10px; }
.rr-message-tools button { border: 0; background: none; color: var(--bh-ink-soft, #6c7c74); padding: 3px 0; cursor: pointer; font-size: 11px; line-height: 1.5; }
.rr-message-tools button:hover { color: var(--bh-cyan, #277969); text-decoration: underline; }
.rr-message-tools button:disabled { opacity: .45; cursor: not-allowed; }
.rr-message-tools button:focus-visible, .rr-activities summary:focus-visible { outline: 2px solid var(--bh-cyan, #277969); outline-offset: 3px; }
.rr-activities { margin-top: 12px; font-size: 12px; color: var(--bh-ink-soft, #6c7c74); }
.rr-activities summary { cursor: pointer; user-select: none; }
.rr-activities summary > span { margin-left: 9px; opacity: .75; font-size: 11px; }
.rr-activities-list { max-height: 180px; overflow-y: auto; padding: 2px 0; }
.rr-active-tools { margin: 0 0 12px; padding: 8px 12px; border-left: 2px solid #a9c5ac; color: var(--bh-ink-soft, #6c7c74); font-size: 12px; background: #edf3ee80; }
.rr-active-tools .rr-activity { margin: 0; }
.rr-activity { display: flex; align-items: flex-start; gap: 6px; margin: 9px 0 0; }
.rr-activity > small { margin-left: auto; white-space: nowrap; font-size: 11px; opacity: .75; }
.rr-activity-indicator { color: var(--bh-cyan, #277969); width: 12px; flex: none; text-align: center; }
.rr-activity.error .rr-activity-indicator { color: #a35f4d; }
.rr-copy-error { color: #a35f4d; font-size: 10px; }
.rr-empty { min-height: 120px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; text-align: center; color: var(--bh-ink-soft, #6c7c74); font-size: 12px; }
.rr-empty img { width: 58px; height: 58px; border-radius: 50%; object-fit: cover; }
.rr-empty p { margin: 0; line-height: 1.8; }
@keyframes rr-thinking { 50% { opacity: .3; } }
@media (prefers-reduced-motion: reduce) { .rr-stream-indicator { animation: none; } }
</style>
