<script setup>
import { computed } from "vue";
import { config } from "../../copy/consoleHelp.js";
import ExplainFold from "../console/ExplainFold.vue";
import FieldHint from "../console/FieldHint.vue";

const props = defineProps({
  detailKey: { type: String, required: true },
  cap: { type: Object, default: null },
});

const detail = computed(() => config.platform.capDetails?.[props.detailKey] || null);

const defaultOn = computed(() => props.cap?.default === true);
</script>

<template>
  <template v-if="detail">
    <ExplainFold v-if="detail.intro || detail.defaultLine" :title="`${cap?.title || detailKey} · 说明`">
      <p v-if="detail.intro">{{ detail.intro }}</p>
      <p v-if="detail.defaultLine" v-html="detail.defaultLine(defaultOn)" />
    </ExplainFold>
    <div v-for="(section, idx) in detail.sections || []" :key="idx" class="platform-section">
      <h4>{{ section.title }}</h4>
      <p v-if="section.text">{{ section.text }}</p>
      <p v-else-if="section.html" v-html="section.html" />
      <pre v-if="section.example" class="platform-example">{{ section.example }}</pre>
    </div>
    <FieldHint v-if="detail.packHint" :html="detail.packHint" />
  </template>
</template>

<style scoped>
.platform-section {
  margin-bottom: 14px;
}

.platform-section h4 {
  margin: 0 0 6px;
  font-size: 13px;
  font-weight: 600;
}

.platform-section p {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
}

.platform-example {
  margin: 8px 0 0;
  padding: 10px 12px;
  font-size: 12px;
  line-height: 1.55;
  background: var(--el-fill-color-light);
  border-radius: 6px;
  white-space: pre-wrap;
}
</style>
