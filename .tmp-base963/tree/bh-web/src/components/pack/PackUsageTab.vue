<script setup>
import { computed, ref, watch } from "vue";
import { marked } from "marked";
import { getConfigPackFile } from "../../api";
import { config } from "../../copy/consoleHelp.js";

const props = defineProps({
  packId: { type: String, required: true },
  usagePath: { type: String, default: null },
});

const content = ref(null);
const loading = ref(false);

const renderedHtml = computed(() => {
  if (!content.value?.isMarkdown) return "";
  return marked.parse(content.value.content || "");
});

const usageFile = computed(() =>
  props.usagePath ? props.usagePath.split("/").pop() : "usage.md",
);

async function load() {
  if (!props.usagePath) {
    content.value = null;
    return;
  }
  loading.value = true;
  try {
    content.value = await getConfigPackFile(props.packId, props.usagePath);
  } finally {
    loading.value = false;
  }
}

watch(() => [props.packId, props.usagePath], load, { immediate: true });
</script>

<template>
  <div v-loading="loading" class="pack-detail-panel">
    <div class="pack-info-meta">
      <strong>使用说明</strong>
      · 来源 <code>{{ usagePath || "（未声明 usage_note）" }}</code>
    </div>
    <div v-if="content?.isMarkdown" class="md-preview" v-html="renderedHtml" />
    <pre v-else-if="content">{{ content.content }}</pre>
    <el-empty v-else description="本 Pack 未声明使用说明（registry/packs.yaml 无 usage_note）" />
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
</style>
