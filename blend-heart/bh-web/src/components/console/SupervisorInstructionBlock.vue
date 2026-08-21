<script setup>
import { computed } from "vue";
import {
  DEFAULT_SUPERVISOR_INSTRUCTION,
  SYSTEM_SUPERVISOR_RULES,
  SYSTEM_SUPERVISOR_TAIL,
  previewRongrongIdlePrompt,
  JOB_PROMPT_PLACEHOLDER,
  WORKER_REPLY_PLACEHOLDER,
} from "../../../../.opencode/lib/bh-supervisor-prompt-lib.js";

const props = defineProps({
  instruction: { type: String, default: "" },
});

const emit = defineEmits(["update:instruction"]);

const userModel = computed({
  get: () => props.instruction,
  set: (v) => emit("update:instruction", v),
});

const composed = computed(() => previewRongrongIdlePrompt(props.instruction));
</script>

<template>
  <div class="sup-ask">
    <p class="sup-label">你的说明（可改）</p>
    <p class="sup-hint">
      只发给融融。留空保存后恢复默认。占位 {{ JOB_PROMPT_PLACEHOLDER }} /
      {{ WORKER_REPLY_PLACEHOLDER }} 由系统尾段提供，不必写在这里。
    </p>
    <el-input
      v-model="userModel"
      type="textarea"
      :rows="10"
      :placeholder="DEFAULT_SUPERVISOR_INSTRUCTION"
    />
    <p class="sup-label">系统规则（不可改 · 拼在说明后面）</p>
    <pre class="sup-sys">{{ SYSTEM_SUPERVISOR_RULES }}</pre>
    <p class="sup-label">系统要求（不可改 · 发出时拼在后面）</p>
    <pre class="sup-sys">{{ SYSTEM_SUPERVISOR_TAIL }}</pre>
    <p class="sup-label">实际发给融融的内容</p>
    <pre class="sup-preview">{{ composed }}</pre>
  </div>
</template>

<style scoped>
.sup-label {
  margin: 12px 0 6px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
.sup-label:first-child {
  margin-top: 0;
}
.sup-hint {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.45;
}
.sup-sys,
.sup-preview {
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
.sup-preview {
  background: var(--el-color-primary-light-9);
  max-height: 320px;
}
</style>
