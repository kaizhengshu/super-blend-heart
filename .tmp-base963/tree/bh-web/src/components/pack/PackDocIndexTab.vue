<script setup>
import { computed, ref, watch } from "vue";
import { marked } from "marked";
import { getConfigPackDocIndex, getConfigPackDocPreview } from "../../api";
import { config } from "../../copy/consoleHelp.js";
import ExplainFold from "../console/ExplainFold.vue";

const props = defineProps({
  packId: { type: String, required: true },
});

const scope = ref("effective");
const docView = ref(null);
const selectedId = ref("");
const preview = ref(null);
const loading = ref(false);
const previewLoading = ref(false);

const entries = computed(() => docView.value?.entries || []);
const selectedEntry = computed(() => entries.value.find((e) => e.id === selectedId.value) || entries.value[0] || null);

const renderedHtml = computed(() => {
  if (!preview.value?.isMarkdown) return "";
  return marked.parse(preview.value.content || "");
});

async function loadIndex() {
  loading.value = true;
  try {
    docView.value = await getConfigPackDocIndex(props.packId, scope.value);
    const list = docView.value?.entries || [];
    if (list.length) {
      if (!list.some((e) => e.id === selectedId.value)) {
        selectedId.value = list[0].id;
        await loadPreview();
      }
    } else {
      selectedId.value = "";
      preview.value = null;
    }
  } finally {
    loading.value = false;
  }
}

async function loadPreview() {
  const entry = selectedEntry.value;
  if (!entry?.path) {
    preview.value = null;
    return;
  }
  previewLoading.value = true;
  try {
    preview.value = await getConfigPackDocPreview(props.packId, entry.path);
  } finally {
    previewLoading.value = false;
  }
}

watch(() => props.packId, loadIndex, { immediate: true });
watch(scope, () => {
  selectedId.value = "";
  loadIndex();
});
watch(selectedId, loadPreview);

function selectEntry(row) {
  selectedId.value = row.id;
}
</script>

<template>
  <div v-loading="loading" class="pack-detail-panel">
    <ExplainFold :title="`架构说明 · doc-index 发现层 · 生效 ${docView?.counts?.effective ?? 0} 条`">
      <p>{{ config.packs.docIndexIntro }}</p>
      <h4 style="margin: 12px 0 6px; font-size: 13px">与 system-nudge 的边界</h4>
      <ul style="margin: 0; padding-left: 18px; line-height: 1.65">
        <li><strong>nudge</strong> — 行为约束层，短纪律常驻上下文。</li>
        <li><strong>doc-index</strong> — 发现索引层，正文 SSOT 在 path，按需 read。</li>
      </ul>
      <p style="margin: 10px 0 0">公共：<code>{{ docView?.publicRel || "registry/doc-index.yaml" }}</code> · Pack：<code>{{ docView?.packRel || `packs/${packId}/doc-index.yaml` }}</code></p>
    </ExplainFold>

    <div style="display: flex; gap: 8px; align-items: center; margin: 12px 0; flex-wrap: wrap">
      <el-button
        size="small"
        :type="scope === 'effective' ? 'primary' : 'default'"
        @click="scope = 'effective'"
      >
        生效 · {{ docView?.counts?.effective ?? 0 }}
      </el-button>
      <el-button
        size="small"
        :type="scope === 'public' ? 'primary' : 'default'"
        @click="scope = 'public'"
      >
        公共 · {{ docView?.counts?.public ?? 0 }}
      </el-button>
      <el-button
        size="small"
        :type="scope === 'pack' ? 'primary' : 'default'"
        @click="scope = 'pack'"
      >
        Pack 专属 · {{ docView?.counts?.pack ?? 0 }}
      </el-button>
      <span style="font-size: 11px; color: var(--el-text-color-secondary); margin-left: auto">{{ entries.length }} 条</span>
    </div>

    <div class="doc-index-split">
      <div>
        <el-table
          v-if="entries.length"
          :data="entries"
          highlight-current-row
          :current-row-key="selectedId"
          row-key="id"
          max-height="420"
          @row-click="selectEntry"
        >
          <el-table-column label="标识" min-width="120">
            <template #default="{ row }">
              <code style="font-size: 11px">{{ row.id }}</code>
              <el-tag v-if="row.source" size="small" style="margin-top: 4px">{{ row.source }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="summary" label="说明" min-width="140" />
          <el-table-column prop="when" label="什么时候用" min-width="120" />
          <el-table-column prop="path" label="文档路径" min-width="140">
            <template #default="{ row }"><code style="font-size: 11px">{{ row.path }}</code></template>
          </el-table-column>
        </el-table>
        <el-empty v-else description="暂无条目" />
      </div>
      <div v-loading="previewLoading" class="pack-preview">
        <template v-if="selectedEntry">
          <div class="pack-preview-head">
            <code>{{ selectedEntry.path }}</code>
            <p class="pack-preview-remark">{{ selectedEntry.when }}</p>
          </div>
          <div v-if="preview?.isMarkdown" class="md-preview" v-html="renderedHtml" />
          <pre v-else-if="preview">{{ preview.content }}</pre>
        </template>
        <el-empty v-else description="选左侧条目预览文档内容" />
      </div>
    </div>
    <p class="view-only-foot">只读 · 改 registry/doc-index.yaml 或 packs/{{ packId }}/doc-index.yaml 后提交仓库</p>
  </div>
</template>

<style scoped>
@import "../../styles/console-help.css";

.md-preview :deep(p),
.md-preview :deep(li) {
  line-height: 1.65;
  font-size: 13px;
}
</style>
