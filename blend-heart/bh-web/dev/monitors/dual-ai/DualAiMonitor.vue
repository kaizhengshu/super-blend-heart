<script setup>
import { onMounted, onUnmounted, ref } from "vue";
import { useRoute } from "vue-router";
import { devLiveStreamUrl } from "../../lib/devApi.js";

const route = useRoute();
const runId = ref(route.query.runId || "");
const lines = ref([]);

/** @type {EventSource|null} */
let es = null;

function classify(chunk) {
  const t = String(chunk || "");
  if (/\[融融|融融代决|待复核|待用户/.test(t)) return "rongrong";
  if (/\[干活|干活AI|执行 Agent/.test(t)) return "worker";
  return "plain";
}

onMounted(() => {
  es = new EventSource(devLiveStreamUrl(String(runId.value)));
  es.onmessage = (ev) => {
    try {
      const d = JSON.parse(ev.data);
      if (d.chunk) {
        for (const part of String(d.chunk).split("\n").filter(Boolean)) {
          lines.value.push({ text: part, kind: classify(part) });
        }
      }
    } catch {
      /* ignore */
    }
  };
});

onUnmounted(() => es?.close());
</script>

<template>
  <div>
    <h3>双 AI 对话 · {{ runId }}</h3>
    <p style="font-size: 12px; color: #888">只读 dialogues · 关窗不断 run</p>
    <div v-if="!lines.length" style="color: #888">等待 dialogues…</div>
    <div v-for="(m, i) in lines" :key="i" class="bubble" :class="m.kind">
      {{ m.text }}
    </div>
  </div>
</template>

<style scoped>
.bubble {
  margin: 6px 0;
  padding: 8px 10px;
  border-radius: 8px;
  white-space: pre-wrap;
  font-size: 13px;
}
.bubble.worker {
  background: #ecfeff;
  border-left: 3px solid #06b6d4;
}
.bubble.rongrong {
  background: #eef2ff;
  border-left: 3px solid #6366f1;
}
.bubble.plain {
  background: #f8fafc;
}
</style>
