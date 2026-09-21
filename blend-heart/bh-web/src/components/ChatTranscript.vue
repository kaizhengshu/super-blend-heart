<script setup>
import MarkdownBody from "./MarkdownBody.vue";

function fmtTime(v) {
  const t = Number(v);
  if (!t || Number.isNaN(t)) return "";
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

defineProps({
  messages: { type: Array, default: () => [] },
  emptyText: { type: String, default: "" },
  compact: { type: Boolean, default: false },
  thinking: { type: Boolean, default: false },
});
</script>

<template>
  <div class="rr-empty" :class="{ compact }" v-if="!messages.length && !thinking">
    <img class="rr-empty__avatar" src="/agent/rongrong-avatar.png" alt="" />
    <p>{{ emptyText }}</p>
  </div>
  <div
    v-for="(m, i) in messages"
    :key="m.id || i"
    class="rr-row"
    :class="[
      m.role === 'user' ? 'is-user' : 'is-rr',
      { compact, pending: Boolean(m.pending) },
    ]"
  >
    <div class="rr-avatar" :class="{ 'rr-avatar--you': m.role === 'user' }" aria-hidden="true">
      <img v-if="m.role !== 'user'" src="/agent/rongrong-avatar.png" alt="" />
      <span v-else>你</span>
    </div>
    <div class="rr-bubble">
      <span class="rr-who">{{ m.role === "user" ? "你" : "融融" }}<span v-if="m.time" class="rr-time">{{ fmtTime(m.time) }}</span></span>
      <div v-if="m.role === 'user'" class="rr-user">{{ m.text }}</div>
      <MarkdownBody v-else :text="m.text" :pending="Boolean(m.pending)" />
      <span v-if="m.streaming" class="rr-generation" role="status">{{ m.text ? '正在回复…' : '思考中…' }}</span>
      <span v-else-if="m.status === 'cancelled'" class="rr-generation">已取消生成</span>
      <span v-if="m.error" class="rr-generation rr-generation--error" role="alert">{{ m.error }}</span>
    </div>
  </div>
  <div
    v-if="thinking && !messages.some((m) => m.streaming)"
    class="rr-row is-rr pending thinking"
    :class="{ compact }"
  >
    <div class="rr-avatar" aria-hidden="true">
      <img src="/agent/rongrong-avatar.png" alt="" />
    </div>
    <div class="rr-bubble rr-bubble--think">
      <span class="rr-who">融融</span>
      <div class="rr-think">
        <span>思考中</span>
        <span class="rr-think__dots" aria-hidden="true" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.rr-generation { display: block; font-size: 12px; color: var(--bh-ink-soft); margin-top: 4px; }
.rr-generation--error { color: var(--el-color-danger); }
.rr-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 96px;
  padding: 16px 12px;
  color: var(--bh-ink-soft);
  text-align: center;
}
.rr-empty__avatar {
  width: 52px;
  height: 52px;
  object-fit: cover;
  border-radius: 50%;
  background: var(--bh-cyan-soft);
}
.rr-empty.compact {
  min-height: 120px;
  padding: 16px 8px;
}
.rr-empty.compact .rr-empty__avatar {
  width: 56px;
  height: 56px;
}
.rr-empty p {
  margin: 0;
  max-width: 28em;
  font-size: 13px;
  line-height: 1.7;
}
.rr-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 0 10px;
  max-width: 92%;
  animation: rr-in 280ms ease-out;
}
.rr-row.is-user {
  margin-left: auto;
  flex-direction: row-reverse;
}
.rr-row.compact {
  max-width: 94%;
  margin-bottom: 10px;
}
.rr-avatar {
  flex: none;
  width: 28px;
  height: 28px;
  overflow: hidden;
  border-radius: 50%;
  background: var(--bh-cyan-soft);
  box-shadow: 0 0 0 2px var(--bh-surface), 0 0 0 3px rgba(14, 138, 150, 0.28);
}
.rr-avatar img {
  width: 118%;
  height: 118%;
  margin: -9%;
  object-fit: cover;
}
.rr-avatar--you {
  display: grid;
  place-items: center;
      background: var(--bh-cyan);
  color: #fff;
  font-size: 12px;
  font-weight: 700;
  box-shadow: 0 0 0 2px var(--bh-surface), 0 0 0 3px rgba(14, 138, 150, 0.28);
}
.rr-bubble {
  min-width: 0;
  padding: 6px 10px 8px;
  border-radius: 12px 12px 12px 4px;
  background: var(--bh-card);
  box-shadow: var(--bh-shadow-soft);
  border: 1px solid var(--bh-line);
}
.is-user .rr-bubble {
  border-radius: 16px 16px 6px 16px;
  background: var(--bh-cyan-soft);
}
.rr-time {
  margin-left: 6px;
  font-size: 10px;
  font-weight: 400;
  color: var(--bh-ink-soft);
  opacity: 0.7;
}
.rr-who {
  display: block;
  margin-bottom: 4px;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0.06em;
  color: var(--bh-ink-soft);
}
.is-user .rr-who {
  text-align: right;
}
.rr-user {
  white-space: pre-wrap;
  font-size: 14px;
  line-height: 1.7;
}
.pending .rr-bubble {
  color: var(--bh-ink-soft);
}
.rr-bubble--think {
  min-width: 7.5em;
}
.rr-think {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13.5px;
  color: var(--bh-ink-soft);
}
.rr-think__dots {
  width: 28px;
  height: 8px;
  background:
    radial-gradient(circle closest-side, var(--bh-cyan) 90%, transparent) 0 50%,
    radial-gradient(circle closest-side, var(--bh-cyan) 90%, transparent) 50% 50%,
    radial-gradient(circle closest-side, var(--bh-cyan) 90%, transparent) 100% 50%;
  background-size: 8px 8px;
  background-repeat: no-repeat;
  animation: rr-dots 1s steps(3) infinite;
}
@keyframes rr-dots {
  to {
    background-position: 100% 50%, 150% 50%, 200% 50%;
  }
}
@media (prefers-reduced-motion: reduce) {
  .rr-think__dots {
    animation: none;
    opacity: 0.7;
  }
}
@keyframes rr-in {
  from {
    opacity: 0;
    transform: translateY(6px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
</style>
