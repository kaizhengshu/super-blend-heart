<script setup>
import { computed } from "vue";
import { marked } from "marked";

const props = defineProps({
  text: { type: String, default: "" },
  pending: { type: Boolean, default: false },
});

marked.setOptions({ gfm: true, breaks: true });

const html = computed(() => {
  const raw = String(props.text || "");
  if (!raw) return "";
  return marked.parse(raw, { async: false });
});
</script>

<template>
  <div v-if="pending" class="md-body md-pending">{{ text }}</div>
  <div v-else class="md-body" v-html="html" />
</template>

<style scoped>
.md-pending {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--bh-ink-soft);
  white-space: pre-wrap;
}
.md-pending::after {
  content: "";
  width: 28px;
  height: 8px;
  background:
    radial-gradient(circle closest-side, var(--bh-lilac) 90%, transparent) 0 50%,
    radial-gradient(circle closest-side, var(--bh-cyan) 90%, transparent) 50% 50%,
    radial-gradient(circle closest-side, var(--bh-lilac) 90%, transparent) 100% 50%;
  background-size: 8px 8px;
  background-repeat: no-repeat;
  animation: md-dots 1s steps(3) infinite;
}
.md-body {
  font-size: 13.5px;
  line-height: 1.6;
  letter-spacing: 0.01em;
  word-break: break-word;
  color: var(--bh-ink);
}
.md-body :deep(p) {
  margin: 0.28em 0;
}
.md-body :deep(p:first-child) {
  margin-top: 0;
}
.md-body :deep(p:last-child) {
  margin-bottom: 0;
}
.md-body :deep(h1),
.md-body :deep(h2),
.md-body :deep(h3),
.md-body :deep(h4) {
  margin: 0.55em 0 0.25em;
  font-weight: 650;
  line-height: 1.4;
  letter-spacing: -0.02em;
}
.md-body :deep(h1) {
  font-size: 1.22em;
}
.md-body :deep(h2) {
  font-size: 1.1em;
}
.md-body :deep(h3),
.md-body :deep(h4) {
  font-size: 1em;
}
.md-body :deep(ul),
.md-body :deep(ol) {
  margin: 0.28em 0;
  padding-left: 1.25em;
}
.md-body :deep(li) {
  margin: 0.08em 0;
}
.md-body :deep(img) {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0.7em 0;
  border-radius: 12px;
  background: #fff;
  box-shadow: var(--bh-shadow-soft);
}
.md-body :deep(code) {
  padding: 0.12em 0.4em;
  border-radius: 5px;
  background: #eef2f7;
  font-family: var(--bh-font-mono);
  font-size: 0.88em;
}
.md-body :deep(pre) {
  margin: 0.65em 0;
  padding: 12px 14px;
  overflow: auto;
  border-radius: 12px;
  background: #161b27;
  color: #e8eef6;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.04);
}
.md-body :deep(pre code) {
  padding: 0;
  background: transparent;
  color: inherit;
}
.md-body :deep(table) {
  width: 100%;
  margin: 0.4em 0;
  border-collapse: separate;
  border-spacing: 0;
  overflow: hidden;
  border-radius: 8px;
  border: 1px solid var(--bh-line);
  font-size: 12px;
}
.md-body :deep(th),
.md-body :deep(td) {
  padding: 4px 8px;
  border-bottom: 1px solid var(--bh-line);
  text-align: left;
}
.md-body :deep(tr:last-child td) {
  border-bottom: 0;
}
.md-body :deep(th) {
  background: #f3f5fb;
  font-weight: 650;
}
.md-body :deep(blockquote) {
  margin: 0.55em 0;
  padding: 0.25em 0.9em;
  border-left: 3px solid var(--bh-cyan);
  color: var(--bh-ink-soft);
}
.md-body :deep(a) {
  color: var(--bh-cyan-deep);
  text-underline-offset: 3px;
}
@keyframes md-dots {
  to {
    background-position: 100% 50%, 150% 50%, 200% 50%;
  }
}
</style>
