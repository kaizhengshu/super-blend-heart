<script setup>
import { ref, onMounted, computed } from "vue";
import { ElMessage } from "element-plus";
import {
  getCompanionConfig,
  patchCompanionConfig,
  getCompletionAsk,
  patchCompletionAsk,
} from "../api";
import { batch } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";
import CompletionAskBlock from "../components/console/CompletionAskBlock.vue";
import SupervisorInstructionBlock from "../components/console/SupervisorInstructionBlock.vue";
import {
  DEFAULT_SUPERVISOR_INSTRUCTION,
  stripSupervisorSystemTail,
} from "../../../.opencode/lib/bh-supervisor-prompt-lib.js";

const loading = ref(true);
const saving = ref(false);
const config = ref(null);
const batchFn = ref(null);
const instruction = ref("");
const idleSec = ref(90);
const userPrompt = ref("");
const askMeta = ref({
  systemPrompt: "",
  defaultUserPrompt: "",
  completionMaxAsks: 3,
});

const rongrongOn = computed({
  get: () => batchFn.value?.enabled !== false,
  set: (v) => {
    if (batchFn.value) batchFn.value.enabled = v !== false;
  },
});

const permSummary = computed(() => {
  const fn = batchFn.value;
  if (!fn) return "";
  if (!fn.enabled) {
    return `只用问询提示词：执行空闲约 ${idleSec.value} 秒后发出下面整段话，按 JSON 判断完成。`;
  }
  const n = fn.maxRounds ?? 5;
  return `执行空闲后会问融融。你的说明 + 系统 JSON/占位拼成整段发给她。最多帮 ${n} 次。`;
});

function normalizeBatchFn(raw) {
  const fn = { ...(raw || {}) };
  delete fn.autonomy;
  const a = Number(fn.maxRounds ?? 5);
  const b = Number(fn.maxClarifications ?? 0);
  fn.maxRounds = Math.max(a > 0 ? a : 5, b > 0 ? b : 0);
  delete fn.maxClarifications;
  fn.enabled = fn.enabled !== false;
  return fn;
}

async function load() {
  loading.value = true;
  try {
    const [companion, ask] = await Promise.all([getCompanionConfig(), getCompletionAsk()]);
    config.value = companion;
    batchFn.value = normalizeBatchFn(companion.functions?.batch_supervisor);
    instruction.value =
      stripSupervisorSystemTail(companion.functions?.batch_supervisor?.instruction) ||
      DEFAULT_SUPERVISOR_INSTRUCTION;
    userPrompt.value = ask.userPrompt || "";
    idleSec.value = Math.round(Number(ask.idleConfirmMs || 90000) / 1000);
    askMeta.value = {
      systemPrompt: ask.systemPrompt || "",
      defaultUserPrompt: ask.defaultUserPrompt || "",
      completionMaxAsks: Number(ask.completionMaxAsks || 3),
    };
  } finally {
    loading.value = false;
  }
}

async function save() {
  saving.value = true;
  try {
    const sent = stripSupervisorSystemTail(instruction.value) || DEFAULT_SUPERVISOR_INSTRUCTION;
    config.value = await patchCompanionConfig({
      functions: {
        batch_supervisor: {
          enabled: batchFn.value?.enabled !== false,
          maxRounds: batchFn.value?.maxRounds,
          instruction: sent,
        },
      },
    });
    batchFn.value = normalizeBatchFn(config.value.functions?.batch_supervisor);
    instruction.value =
      stripSupervisorSystemTail(config.value.functions?.batch_supervisor?.instruction) || sent;
    await patchCompletionAsk({
      userPrompt: userPrompt.value,
      idleConfirmMs: Math.max(10, Number(idleSec.value) || 90) * 1000,
    });
    ElMessage.success("已保存 · 下一轮跑批生效");
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <ExplainFold :title="batch.supervisor.title">
      <p>{{ batch.supervisor.intro }}</p>
    </ExplainFold>
    <div v-if="batchFn" class="perm-page">
      <p class="perm-lead">
        这是所有定时任务的规则。次数上限、盯场说明都在本页改。
      </p>
      <el-alert type="info" :closable="false" show-icon class="perm-summary">
        {{ permSummary }}
      </el-alert>

      <section class="perm-block">
        <h3>1. 执行空闲后谁来盯</h3>
        <el-radio-group v-model="rongrongOn" class="perm-modes">
          <el-radio :label="true" :value="true" border>
            <span class="perm-mode-label">融融替你盯</span>
            <span class="perm-mode-desc">停下来后把最新回复交给融融：问她就代答，像做完了就确认，真完成才收工。</span>
          </el-radio>
          <el-radio :label="false" :value="false" border>
            <span class="perm-mode-label">只用问询提示词</span>
            <span class="perm-mode-desc">Runner 发出下面整段话，按系统 JSON 判断完成。不调用融融。</span>
          </el-radio>
        </el-radio-group>
      </section>

      <template v-if="batchFn.enabled">
        <section class="perm-block">
          <h3>2. 遇到问题时怎么办</h3>
          <SupervisorInstructionBlock v-model:instruction="instruction" />
        </section>

        <section class="perm-block">
          <h3>3. 最多帮几次</h3>
          <p class="perm-caption">答疑和确认完成算在一起。用尽这轮算没验过，任务仍待跑。</p>
          <el-input-number v-model="batchFn.maxRounds" :min="1" :max="3000" />
        </section>

        <section class="perm-block">
          <h3>4. 执行空闲多久才问融融</h3>
          <p class="perm-caption">默认 90 秒。OpenCode 已报空闲时，第一次往往会更快。</p>
          <el-input-number v-model="idleSec" :min="10" :max="600" :step="10" />
          <span class="perm-unit">秒</span>
        </section>
      </template>

      <template v-else>
        <section class="perm-block">
          <h3>2. 问询提示词</h3>
          <p class="perm-caption">
            执行空闲后发给执行 Agent。你的说明可改；系统要求的完成 JSON 不可改，会拼在后面。
          </p>
          <CompletionAskBlock
            v-model:user-prompt="userPrompt"
            :system-prompt="askMeta.systemPrompt"
            :default-user-prompt="askMeta.defaultUserPrompt"
          />
        </section>

        <section class="perm-block">
          <h3>3. 执行空闲多久才发问询</h3>
          <p class="perm-caption">默认 90 秒。OpenCode 已报空闲时，第一次往往会更快。</p>
          <el-input-number v-model="idleSec" :min="10" :max="600" :step="10" />
          <span class="perm-unit">秒</span>
        </section>
      </template>

      <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      <span class="perm-caption" style="margin-left: 8px">下一轮跑批生效，不用重启。</span>
    </div>
  </div>
</template>

<style scoped>
.perm-page {
  max-width: 720px;
}
.perm-lead {
  margin: 0 0 12px;
  color: var(--el-text-color-regular);
  font-size: 14px;
  line-height: 1.6;
}
.perm-summary {
  margin-bottom: 20px;
}
.perm-block {
  margin-bottom: 22px;
}
.perm-block h3 {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 600;
}
.perm-caption {
  margin: 0 0 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
  line-height: 1.5;
}
.perm-modes {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
}
.perm-modes :deep(.el-radio) {
  height: auto;
  margin: 0;
  padding: 10px 14px;
  align-items: flex-start;
  white-space: normal;
}
.perm-modes :deep(.el-radio__label) {
  white-space: normal;
}
.perm-mode-label {
  display: block;
  font-weight: 600;
  margin-bottom: 2px;
}
.perm-mode-desc {
  display: block;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  font-weight: 400;
}
.perm-unit {
  margin-left: 8px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
