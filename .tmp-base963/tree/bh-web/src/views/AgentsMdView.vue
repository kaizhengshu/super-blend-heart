<script setup>
import { computed, onMounted, ref } from "vue";
import { getAgentsMd, saveAgentsMd } from "../api";
import { config } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";
import MarkdownBody from "../components/MarkdownBody.vue";

const loading = ref(true);
const saving = ref(false);
const fileKey = ref("root");
const content = ref("");
const savedContent = ref("");
const meta = ref(null);
const mode = ref("edit");

const files = [
  { key: "root", path: "AGENTS.md" },
  { key: "base", path: "blend-heart/AGENTS.md" },
];

const currentFile = computed(() => files.find((f) => f.key === fileKey.value) || files[0]);
const dirty = computed(() => content.value !== savedContent.value);

async function load(key) {
  loading.value = true;
  try {
    const data = await getAgentsMd(key);
    meta.value = data;
    content.value = data.content || "";
    savedContent.value = data.content || "";
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    loading.value = false;
  }
}

async function switchFile(key) {
  if (key === fileKey.value) return;
  if (dirty.value) {
    try {
      await ElMessageBox.confirm("当前文件有未保存修改，切换后修改将丢失。继续？", "未保存修改", {
        confirmButtonText: "放弃修改",
        cancelButtonText: "取消",
        type: "warning",
      });
    } catch {
      return;
    }
  }
  fileKey.value = key;
  await load(key);
}

async function save() {
  saving.value = true;
  try {
    const r = await saveAgentsMd(fileKey.value, content.value);
    meta.value = { ...meta.value, size: r.size, exists: true };
    savedContent.value = content.value;
    ElMessage.success(`已保存 ${r.rel}（${r.size} 字节）`);
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

onMounted(() => load("root"));
</script>

<template>
  <div v-loading="loading" class="am-page">
    <ExplainFold :title="config.agentsMd.title">
      <p>{{ config.agentsMd.intro }}</p>
      <p>{{ config.agentsMd.saveHint }}</p>
    </ExplainFold>

    <div class="am-toolbar">
      <el-radio-group :model-value="fileKey" @change="switchFile">
        <el-radio-button v-for="f in files" :key="f.key" :value="f.key">
          {{ f.path }}
        </el-radio-button>
      </el-radio-group>
      <el-radio-group v-model="mode">
        <el-radio-button value="edit">编辑</el-radio-button>
        <el-radio-button value="preview">预览</el-radio-button>
      </el-radio-group>
    </div>

    <div class="am-meta">
      <code>{{ currentFile.path }}</code>
      <el-tag v-if="meta?.exists" size="small" type="success">存在 · {{ meta.size }} 字节</el-tag>
      <el-tag v-else size="small" type="warning">{{ config.agentsMd.missingHint }}</el-tag>
      <el-tag v-if="dirty" size="small" type="danger">{{ config.agentsMd.dirtyHint }}</el-tag>
    </div>

    <el-input
      v-if="mode === 'edit'"
      v-model="content"
      type="textarea"
      :rows="22"
      resize="vertical"
      class="am-editor"
      placeholder="在这里编辑 AGENTS.md（Markdown）…"
    />
    <div v-else class="am-preview">
      <MarkdownBody :text="content" />
    </div>

    <div class="am-foot">
      <span class="am-path">真源：{{ currentFile.path }}（相对工作区根）</span>
      <el-button :disabled="!dirty" type="primary" :loading="saving" @click="save">保存</el-button>
    </div>
  </div>
</template>

<style scoped>
.am-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  margin: 12px 0;
}
.am-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.am-meta code {
  padding: 2px 8px;
  border-radius: 5px;
  background: #eef2f7;
  font-family: var(--bh-font-mono);
  font-size: 12px;
}
.am-editor :deep(textarea) {
  font-family: var(--bh-font-mono);
  font-size: 13px;
  line-height: 1.55;
}
.am-preview {
  padding: 14px 16px;
  border: 1px solid var(--bh-line);
  border-radius: 10px;
  background: #fff;
  min-height: 240px;
}
.am-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 12px;
}
.am-path {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
