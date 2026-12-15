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
    <p class="ask-label">你的说明（可改）</p>
    <el-input
      v-model="userModel"
      type="textarea"
      :rows="4"
      :placeholder="
        jobOverride
          ? '留空 = 跟全局默认'
          : defaultUserPrompt || '请说明本次是否已经做完…'
      "
    />
    <p class="ask-label">系统要求（不可改 · 发出时拼在后面）</p>
    <pre class="ask-sys">{{ systemPrompt }}</pre>
    <p class="ask-label">实际发给执行 Agent 的内容</p>
    <pre class="ask-preview">{{ composed }}</pre>
  </div>
</template>

<style scoped>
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
</style>
