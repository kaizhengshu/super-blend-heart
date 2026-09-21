<script setup>
import { computed } from "vue";
import { cronHuman } from "../../composables/useBatchTopic.js";

const props = defineProps({
  schedule: { type: String, default: "" },
});

const label = computed(() => {
  const h = cronHuman(props.schedule);
  return h && h !== props.schedule ? `⇒ ${h}` : "";
});
</script>

<template>
  <div v-if="label" class="cron-hint">{{ label }}</div>
  <div class="cron-help">
    <div>
      <strong>填写格式：</strong>仅支持 5 段 <code>分 时 日 月 周</code>（空格分隔），按分钟触发；不支持秒级 cron。
    </div>
    <div>
      字段范围：分 0-59 · 时 0-23 · 日 1-31 · 月 1-12（可用 JAN-DEC）· 周 0-6（0=周日，可用
      SUN-SAT）。支持 <code>*</code> 任意、<code>a-b</code> 范围、<code>*/c</code> 或
      <code>a-b/c</code> 步进、<code>a,b,c</code> 列表。
    </div>
    <div>
      示例：<code>0 4 * * *</code>＝每天 04:00 · <code>*/30 * * * *</code>＝每 30 分钟 ·
      <code>0 9 * * 1-5</code>＝周一至周五 09:00 · 也可用宏 <code>@daily</code>、
      <code>@hourly</code>。按服务器本地时间（Asia/Shanghai）执行。
    </div>
  </div>
</template>
