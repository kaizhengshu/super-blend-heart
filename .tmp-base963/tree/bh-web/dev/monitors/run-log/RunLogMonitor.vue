<script setup>
import { onMounted, onUnmounted, ref } from "vue";
import { useRoute } from "vue-router";
import { devLogStreamUrl } from "../../lib/devApi.js";

const route = useRoute();
const runId = ref(route.query.runId || "");
const text = ref("");

/** @type {EventSource|null} */
let es = null;

onMounted(() => {
  es = new EventSource(devLogStreamUrl(String(runId.value)));
  es.onmessage = (ev) => {
    try {
      const d = JSON.parse(ev.data);
      if (d.chunk) text.value += d.chunk;
    } catch {
      /* ignore */
    }
  };
});

onUnmounted(() => es?.close());
</script>

<template>
  <div>
    <h3>run.log · {{ runId }}</h3>
    <pre style="white-space: pre-wrap; background: #111; color: #0f0; padding: 12px; min-height: 200px">{{ text || "等待日志…" }}</pre>
  </div>
</template>
