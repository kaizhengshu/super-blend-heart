<template>
  <div class="topic-progress-view">
    <div class="tpv-header">
      <div>
        <div class="tpv-title">续跑账本</div>
        <div class="tpv-sub">topic-progress.md · Agent 续跑时读取</div>
      </div>
      <div class="tpv-meta">
        <span v-if="parsed.updated" class="tpv-updated">更新 {{ parsed.updated }}</span>
        <el-button v-if="editable && !editing" size="small" @click="startEdit">编辑</el-button>
        <template v-if="editing">
          <el-button size="small" @click="cancelEdit">取消</el-button>
          <el-button size="small" type="primary" :loading="saving" @click="save">保存</el-button>
        </template>
        <el-button v-if="!editing" size="small" text @click="showRaw = !showRaw">
          {{ showRaw ? "卡片视图" : "源文件" }}
        </el-button>
      </div>
    </div>

    <template v-if="showRaw && !editing">
      <pre class="tpv-raw">{{ content }}</pre>
    </template>

    <template v-else-if="editing">
      <el-form label-position="top" class="tpv-form">
        <el-form-item label="摘要 summary">
          <el-input v-model="form.summary" type="textarea" :rows="3" />
          <FieldHint :html="topic.progress.summaryHint" />
        </el-form-item>
        <el-form-item label="下一步 next">
          <el-input v-model="form.next" type="textarea" :rows="2" />
          <FieldHint :html="topic.progress.nextHint" />
        </el-form-item>
        <el-form-item label="native_hint（每行一条 · 须为 Pack 产出路径）">
          <el-input v-model="form.nativeHintText" type="textarea" :rows="4" />
          <FieldHint :html="nativeHintHelpHtml" />
          <ul v-if="artifactPaths.length" class="tpv-path-list">
            <li v-for="(p, i) in artifactPaths.slice(0, 6)" :key="i">
              <code>{{ p }}</code>
            </li>
          </ul>
        </el-form-item>
      </el-form>
    </template>

    <template v-else>
      <div class="tpv-cards">
        <section class="tpv-card tpv-card-summary">
          <div class="tpv-card-label">当前进展</div>
          <p class="tpv-card-body">{{ parsed.summary || "—" }}</p>
        </section>
        <section class="tpv-card tpv-card-next">
          <div class="tpv-card-label">接下来做什么</div>
          <p class="tpv-card-body">{{ parsed.next || "—" }}</p>
        </section>
      </div>
      <section v-if="parsed.native_hint.length" class="tpv-hints">
        <div class="tpv-card-label">续跑参考路径</div>
        <ul class="tpv-hint-list">
          <li v-for="(h, i) in parsed.native_hint" :key="i">
            <code>{{ h }}</code>
          </li>
        </ul>
      </section>
      <p v-else class="tpv-empty-hints">暂无 native_hint 路径</p>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch } from "vue";
import { ElMessage } from "element-plus";
import { parseTopicProgress } from "../utils/topicProgress.js";
import { patchTopicProgress } from "../api.js";
import { topic } from "../copy/consoleHelp.js";
import FieldHint from "./console/FieldHint.vue";

const props = defineProps({
  content: { type: String, default: "" },
  topicId: { type: String, default: "" },
  editable: { type: Boolean, default: true },
  artifactPaths: { type: Array, default: () => [] },
});

const emit = defineEmits(["saved"]);

const showRaw = ref(false);
const editing = ref(false);
const saving = ref(false);
const form = ref({ summary: "", next: "", nativeHintText: "" });

const parsed = computed(() => parseTopicProgress(props.content));

const nativeHintHelpHtml = computed(() => {
  const paths =
    props.artifactPaths.length > 0
      ? `<strong>${topic.progress.nativeHintPathsLabel}</strong>：见下方列表`
      : topic.progress.nativeHintEmpty;
  return `${topic.progress.nativeHintWhat}<br><strong>格式</strong>：${topic.progress.nativeHintFormat}<br>${paths}`;
});

function startEdit() {
  form.value = {
    summary: parsed.value.summary,
    next: parsed.value.next,
    nativeHintText: parsed.value.native_hint.join("\n"),
  };
  showRaw.value = false;
  editing.value = true;
}

function cancelEdit() {
  editing.value = false;
}

async function save() {
  if (!props.topicId) return;
  saving.value = true;
  try {
    const native_hint = form.value.nativeHintText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    await patchTopicProgress(props.topicId, {
      summary: form.value.summary,
      next: form.value.next,
      native_hint,
    });
    ElMessage.success("已保存续跑账本");
    editing.value = false;
    emit("saved");
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

watch(
  () => props.content,
  () => {
    if (!editing.value) showRaw.value = false;
  },
);
</script>

<style scoped>
.topic-progress-view {
  max-width: 720px;
}

.tpv-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.tpv-title {
  font-size: 15px;
  font-weight: 600;
}

.tpv-sub {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-top: 2px;
}

.tpv-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.tpv-updated {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.tpv-cards {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  margin-bottom: 16px;
}

@media (max-width: 640px) {
  .tpv-cards {
    grid-template-columns: 1fr;
  }
}

.tpv-card {
  padding: 14px 16px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-left-width: 3px;
}

.tpv-card-summary {
  background: var(--el-color-success-light-9);
  border-left-color: var(--el-color-success);
}

.tpv-card-next {
  background: var(--el-color-warning-light-9);
  border-left-color: var(--el-color-warning);
}

.tpv-card-label {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--el-text-color-secondary);
  margin-bottom: 8px;
}

.tpv-card-body {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--el-text-color-primary);
  white-space: pre-wrap;
  word-break: break-word;
}

.tpv-hints {
  padding: 12px 14px;
  background: var(--el-fill-color-lighter);
  border-radius: 8px;
}

.tpv-hint-list {
  margin: 8px 0 0;
  padding-left: 0;
  list-style: none;
}

.tpv-hint-list li {
  margin: 6px 0;
  font-size: 12px;
}

.tpv-hint-list code {
  font-family: ui-monospace, monospace;
  font-size: 12px;
  color: var(--el-color-primary);
  word-break: break-all;
}

.tpv-path-list {
  margin: 8px 0 0;
  padding-left: 0;
  list-style: none;
}

.tpv-path-list code {
  font-size: 11px;
  word-break: break-all;
  color: var(--el-color-primary);
}

.tpv-empty-hints {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.tpv-raw {
  margin: 0;
  padding: 14px;
  font-size: 12px;
  line-height: 1.55;
  background: var(--el-fill-color-light);
  border-radius: 6px;
  white-space: pre-wrap;
  word-break: break-word;
}

.tpv-form {
  max-width: 640px;
}
</style>
