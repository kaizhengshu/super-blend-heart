<script setup>
import { computed } from "vue";
import { cronHuman } from "../../composables/useBatchTopic.js";
import HelpTip from "./HelpTip.vue";

const props = defineProps({
  schedule: { type: String, default: "" },
  /** 行内只保留动态释义与 ? 入口；示例并入教程浮层 */
  collapse: { type: Boolean, default: false },
});

const label = computed(() => {
  const h = cronHuman(props.schedule);
  return h && h !== props.schedule ? `⇒ ${h}` : "";
});

const examples = [
  { expr: "0 4 * * *", text: "每天 04:00" },
  { expr: "*/30 * * * *", text: "每半小时" },
  { expr: "0 9 * * 1-5", text: "工作日 09:00" },
];
</script>

<template>
  <div v-if="!collapse && label" class="cron-hint">{{ label }}</div>
  <div class="cron-examples" :class="{ 'cron-examples--compact': collapse }">
    <div v-if="collapse && label" class="cron-hint cron-hint--inline">{{ label }}</div>
    <div v-if="!collapse" class="cron-examples-list">
      <span v-for="ex in examples" :key="ex.expr"><code>{{ ex.expr }}</code> {{ ex.text }}</span>
    </div>
    <HelpTip label="定时规则" placement="bottom-start" width="min(440px, calc(100vw - 48px))">
      <div class="cron-tutorial">
        <h3>定时规则 · 详细教程</h3>
        <p>依次填写 <code>分 时 日 月 周</code>，用空格分隔。仅支持 5 段，按分钟触发，不支持秒级规则。</p>
        <template v-if="collapse">
          <h4>常用示例</h4>
          <ul>
            <li v-for="ex in examples" :key="ex.expr"><code>{{ ex.expr }}</code>：{{ ex.text }}</li>
          </ul>
        </template>
        <h4>字段范围</h4>
        <p>分：0–59；时：0–23；日：1–31；月：1–12（JAN–DEC）；周：0–6（SUN–SAT，0 为周日）。</p>
        <h4>常用写法</h4>
        <ul>
          <li><code>*</code>：任意值，例如小时填 * 表示每小时。</li>
          <li><code>a-b</code>：范围，例如周填 1-5 表示周一至周五。</li>
          <li><code>*/c</code>、<code>a-b/c</code>：步进，例如分填 */15 表示每 15 分钟。</li>
          <li><code>a,b,c</code>：多个值，例如时填 8,18 表示 08 时和 18 时。</li>
        </ul>
        <h4>更多示例</h4>
        <ul>
          <li><code>30 8 * * *</code>：每天 08:30</li>
          <li><code>0 9 * * 1</code>：每周一 09:00</li>
          <li><code>0 9 1 * *</code>：每月 1 日 09:00</li>
          <li><code>@daily</code>：每天 00:00；<code>@hourly</code>：每小时整点</li>
        </ul>
        <p class="cron-tutorial-note">按服务器本地时间（Asia/Shanghai）执行。填写后可点击「校验并预览最近 3 次」确认执行时间。</p>
      </div>
    </HelpTip>
  </div>
</template>

<style scoped>
.cron-examples {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  width: 100%;
  margin-top: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1.8;
}
.cron-examples--compact {
  margin-top: 4px;
  align-items: center;
  gap: 4px;
  line-height: 1.4;
}
.cron-examples-list {
  display: flex;
  flex: 1;
  flex-wrap: wrap;
  gap: 4px 18px;
  min-width: 0;
}
.cron-hint--inline {
  margin-top: 0;
}
.cron-examples-list span {
  display: inline-block;
}
.cron-examples code {
  color: var(--el-text-color-regular);
}
.cron-tutorial {
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.cron-tutorial h3 {
  margin: 0 0 12px;
  font-size: 15px;
  color: var(--el-text-color-primary);
}
.cron-tutorial h4 {
  margin: 14px 0 4px;
  color: var(--el-text-color-primary);
}
.cron-tutorial p {
  margin: 0 0 8px;
}
.cron-tutorial ul {
  margin: 0;
  padding-left: 20px;
}
.cron-tutorial li {
  margin: 4px 0;
}
.cron-tutorial-note {
  margin-top: 14px !important;
  color: var(--el-text-color-secondary);
}
</style>
