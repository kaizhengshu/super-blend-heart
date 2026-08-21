<script setup>
import { onMounted, ref } from "vue";
import { getSystemsConfig } from "../api";
import { config } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";

const loading = ref(true);
const data = ref(null);

async function load() {
  loading.value = true;
  try {
    data.value = await getSystemsConfig();
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <ExplainFold :title="config.systems.title">
      <p>{{ config.systems.intro }}</p>
    </ExplainFold>
    <pre v-if="data" style="white-space: pre-wrap; margin-top: 12px">{{ data.markdown }}</pre>
  </div>
</template>
