<script setup>
import { ref, computed } from "vue";

const props = defineProps({
  lastUpdate: { type: Object, default: null },
});
const open = ref([]);

const rows = computed(() => (props.lastUpdate?.changes || []).map((c, i) => ({ ...c, i })));

function actionType(a) {
  return (
    {
      新增: "success",
      覆盖: "primary",
      自动合并: "warning",
      删除: "danger",
      保留本地: "info",
      冲突: "danger",
    }[a] || "info"
  );
}
</script>

<template>
  <div v-if="lastUpdate" class="bu-result">
    <div class="bu-version">
      v{{ lastUpdate.version }}
      <span v-if="lastUpdate.previousVersion" class="muted">（自 v{{ lastUpdate.previousVersion }}）</span>
    </div>

    <template v-if="lastUpdate.releaseNotes">
      <div class="bu-sec">📋 更新内容</div>
      <pre class="bu-notes">{{ lastUpdate.releaseNotes }}</pre>
    </template>
    <div v-else class="bu-sec">
      📋 更新内容 <span class="muted">（本包未附带升级说明）</span>
    </div>

    <el-alert
      v-if="lastUpdate.buildNote"
      type="warning"
      :title="lastUpdate.buildNote"
      :closable="false"
      class="bu-alert"
    />
    <el-alert
      v-if="lastUpdate.restartNote"
      type="info"
      :title="lastUpdate.restartNote"
      :closable="false"
      class="bu-alert"
    />

    <el-collapse v-model="open">
      <el-collapse-item title="升级清单（变更文件）" name="list">
        <el-table v-if="rows.length" :data="rows" size="small" max-height="320">
          <el-table-column label="操作" width="92">
            <template #default="{ row }">
              <el-tag :type="actionType(row.action)" size="small">{{ row.action }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="rel" label="文件" min-width="220" />
          <el-table-column prop="note" label="说明" min-width="160" />
        </el-table>
        <div v-else class="muted">本次无变更文件</div>
      </el-collapse-item>
    </el-collapse>

    <div v-if="lastUpdate.conflicts?.length" class="bu-warn">
      ⚠️ 冲突 {{ lastUpdate.conflicts.length }} 个：
      <span v-for="c in lastUpdate.conflicts" :key="c.rel">{{ c.rel }}；</span>
    </div>
  </div>
</template>

<style scoped>
.bu-result {
  margin-top: 12px;
}
.bu-version {
  font-weight: 600;
  margin-bottom: 6px;
}
.bu-sec {
  font-weight: 600;
  margin: 8px 0 4px;
}
.bu-notes {
  background: #f8f9fb;
  border: 1px solid #e4e7ed;
  border-radius: 4px;
  padding: 8px 10px;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 220px;
  overflow: auto;
  line-height: 1.6;
}
.bu-alert {
  margin-top: 8px;
}
.bu-warn {
  margin-top: 8px;
  color: #e6a23c;
  font-size: 13px;
}
.muted {
  color: #909399;
  font-size: 12px;
}
</style>
