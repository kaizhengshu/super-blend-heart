<script setup>
defineProps({
  health: { type: Object, default: () => ({}) },
});

const labels = {
  ledger: "Token 账本",
  provider: "模型服务",
  retry: "重试情况",
  context: "上下文完整性",
  compaction: "压缩恢复",
  budget: "预算提醒",
};
const statusLabels = { ok: "正常", warning: "接近提醒线", exceeded: "已达提醒线", degraded: "降级", watch: "关注", unknown: "待采集" };
function statusType(status) {
  return status === "ok" ? "success" : status === "exceeded" || status === "degraded" ? "danger" : status === "warning" || status === "watch" ? "warning" : "info";
}
</script>

<template>
  <div class="health-grid">
    <el-card v-for="(item, key) in health" :key="key" class="health-card" shadow="never">
      <div class="health-label">{{ labels[key] || key }}</div>
      <el-tag :type="statusType(item.status)">{{ statusLabels[item.status] || item.status || "未知" }}</el-tag>
      <div class="health-detail">{{ item.events ?? item.failedEvents ?? item.retries ?? item.reason ?? "" }}</div>
    </el-card>
  </div>
</template>

<style scoped>
.health-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-bottom: 16px; }
.health-card { min-height: 92px; }
.health-label { font-size: 13px; font-weight: 600; margin-bottom: 10px; }
.health-detail { color: var(--el-text-color-secondary); font-size: 12px; margin-top: 8px; min-height: 16px; }
@media (max-width: 760px) { .health-grid { grid-template-columns: 1fr; } }
</style>
