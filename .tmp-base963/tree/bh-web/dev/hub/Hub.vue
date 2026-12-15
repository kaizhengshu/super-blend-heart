<script setup>
import { ref } from "vue";
import { devRecentRuns, saveRecentRun } from "../lib/devApi.js";

const runId = ref(devRecentRuns()[0] || "");
const monitorType = ref("dual-ai");

const MONITORS = [
  { value: "dual-ai", label: "双 AI 对话", needsRun: true },
  { value: "run-log", label: "Run 日志", needsRun: true },
  { value: "scheduler", label: "Scheduler / orphan（占位）", needsRun: false },
  { value: "opencode", label: "OpenCode 托管（占位）", needsRun: false },
];

function openMonitor() {
  const kind = MONITORS.find((m) => m.value === monitorType.value);
  const id = String(runId.value || "").trim();
  if (kind?.needsRun) {
    if (!id) return;
    saveRecentRun(id);
  }
  const q = kind?.needsRun ? `?runId=${encodeURIComponent(id)}` : "";
  window.open(`/dev.html#/monitor/${monitorType.value}${q}`, "_blank", "noopener,noreferrer");
}
</script>

<template>
  <el-card header="监控调度台">
    <p style="font-size: 12px; color: #888; margin-top: 0">
      只读旁路望远镜。关窗不 cancel run、不改 heartbeat。
    </p>
    <el-form label-width="100px" style="max-width: 480px">
      <el-form-item label="Run ID">
        <el-input v-model="runId" placeholder="run-20260814-..." />
      </el-form-item>
      <el-form-item label="监控器">
        <el-select v-model="monitorType" style="width: 100%">
          <el-option v-for="m in MONITORS" :key="m.value" :label="m.label" :value="m.value" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" @click="openMonitor">新开 blank 监控窗</el-button>
      </el-form-item>
    </el-form>
  </el-card>
</template>
