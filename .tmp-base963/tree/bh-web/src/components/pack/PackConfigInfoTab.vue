<script setup>
import { computed, ref, watch } from "vue";
import { marked } from "marked";
import { getConfigPackFile } from "../../api";
import { config } from "../../copy/consoleHelp.js";

const props = defineProps({
  pack: { type: Object, required: true },
});

const folderOpen = ref({ registry: true, "pack-protocol": true });
const selectedFile = ref("registry/packs.yaml");
const preview = ref(null);
const loading = ref(false);

const activeNode = computed(() => findNode(props.pack.infoTree || [], selectedFile.value));

const renderedHtml = computed(() => {
  if (!preview.value?.isMarkdown) return "";
  return marked.parse(preview.value.content || "");
});

function findNode(nodes, key) {
  for (const n of nodes) {
    if (n.key === key) return n;
    if (n.children) {
      const hit = findNode(n.children, key);
      if (hit) return hit;
    }
  }
  return null;
}

function toggleFolder(id) {
  folderOpen.value[id] = !folderOpen.value[id];
}

async function loadPreview(path) {
  selectedFile.value = path;
  loading.value = true;
  try {
    preview.value = await getConfigPackFile(props.pack.id, path);
  } finally {
    loading.value = false;
  }
}

watch(
  () => props.pack?.id,
  () => {
    selectedFile.value = "registry/packs.yaml";
    loadPreview("registry/packs.yaml");
  },
  { immediate: true },
);
</script>

<template>
  <div class="pack-detail-panel">
    <div class="pack-info-meta">
      <strong>{{ pack.label }}</strong>
      · 入口类型 <code>{{ pack.entryType || "—" }}</code>
      · 入口名 <code>{{ pack.entry || "—" }}</code>
      · 开题编号 <code>{{ pack.routeId ?? pack.route ?? "—" }}</code>
      · 产物 <code>{{ pack.output || "—" }}</code>
    </div>
    <div class="pack-split">
      <div class="pack-file-tree">
        <template v-for="folder in pack.infoTree || []" :key="folder.id">
          <div class="pack-folder-head" @click="toggleFolder(folder.id)">
            {{ folderOpen[folder.id] ? "▾" : "▸" }} {{ folder.label }}
          </div>
          <template v-if="folderOpen[folder.id]">
            <div
              v-for="file in folder.children || []"
              :key="file.key"
              class="pack-file-row"
              :class="{ active: selectedFile === file.key }"
              @click="loadPreview(file.key)"
            >
              <span>
                {{ file.label }}
                <span v-if="file.required === false" style="font-size: 11px; color: var(--el-text-color-secondary)">（可选）</span>
                <span v-else style="font-size: 11px; color: var(--el-color-warning)">（必须）</span>
              </span>
              <span v-if="file.remark" class="pack-file-remark">{{ file.remark }}</span>
            </div>
          </template>
        </template>
      </div>
      <div v-loading="loading" class="pack-preview">
        <div class="pack-preview-head">
          <code>{{ selectedFile }}</code>
          <span v-if="activeNode" style="margin-left: 8px; font-size: 11px">
            {{ activeNode.required === false ? "（可选）" : "（必须）" }}
          </span>
          <p v-if="activeNode?.remark" class="pack-preview-remark">{{ activeNode.remark }}</p>
        </div>
        <div v-if="preview?.isMarkdown" class="md-preview" v-html="renderedHtml" />
        <pre v-else-if="preview">{{ preview.content }}</pre>
      </div>
    </div>
    <p class="view-only-foot">{{ config.packs.viewOnlyFoot }}</p>
  </div>
</template>

<style scoped>
@import "../../styles/console-help.css";

.md-preview :deep(h1),
.md-preview :deep(h2),
.md-preview :deep(h3) {
  margin: 12px 0 8px;
}

.md-preview :deep(p),
.md-preview :deep(li) {
  line-height: 1.65;
  font-size: 13px;
}

.md-preview :deep(pre) {
  overflow: auto;
  font-size: 11px;
}
</style>
