<script setup>
import { computed } from "vue";

const props = defineProps({
  userPrompt: { type: String, default: "" },
  systemPrompt: { type: String, default: "" },
  defaultUserPrompt: { type: String, default: "" },
  globalUserPrompt: { type: String, default: "" },
  jobOverride: { type: Boolean, default: false },
});

const emit = defineEmits(["update:userPrompt"]);

const userModel = computed({
  get: () => props.userPrompt,
  set: (v) => emit("update:userPrompt", v),
});

const effectiveUser = computed(() => {
  const local = String(props.userPrompt || "").trim();
  if (local) return local;
  if (props.jobOverride) {
    return String(props.globalUserPrompt || "").trim() || props.defaultUserPrompt;
  }
  return String(props.userPrompt || "").trim() || props.defaultUserPrompt;
});

const composed = computed(() => {
  const user = effectiveUser.value || props.defaultUserPrompt;
  return `${user}\n\n${props.systemPrompt}`;
});
</script>

<template>
  <div class="ask-block">
    <p class="ask-label">你的说明（可修改）</p>
    <el-input
      v-model="userModel"
      type="textarea"
      :rows="3"
      :placeholder="
        jobOverride
          ? '留空 = 跟全局默认'
          : defaultUserPrompt || '请说明本次是否已经做完…'
      "
    />
    <details class="ask-details">
      <summary>查看系统要求与完整发送内容</summary>
      <div class="ask-details-body">
        <p class="ask-label">系统要求（自动追加，不可修改）</p>
        <pre class="ask-sys">{{ systemPrompt }}</pre>
        <p class="ask-label">实际发给执行 Agent 的完整内容</p>
        <pre class="ask-preview">{{ composed }}</pre>
      </div>
    </details>
  </div>
</template>

<style scoped>
.ask-block {
  width: 100%;
}
.ask-label {
  margin: 12px 0 6px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.ask-label:first-child {
  margin-top: 0;
}
.ask-sys,
.ask-preview {
  margin: 0;
  padding: 10px 12px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 220px;
  overflow: auto;
}
.ask-preview {
  background: var(--el-color-primary-light-9);
}
.ask-details {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--bh-line, rgba(28, 36, 52, 0.12));
}
.ask-details > summary {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  list-style: none;
}
.ask-details > summary::-webkit-details-marker {
  display: none;
}
.ask-details > summary::before {
  content: "▸";
  display: inline-block;
  font-size: 11px;
  transition: transform 0.15s ease;
}
.ask-details[open] > summary::before {
  transform: rotate(90deg);
}
.ask-details-body {
  margin-top: 8px;
}
</style>
