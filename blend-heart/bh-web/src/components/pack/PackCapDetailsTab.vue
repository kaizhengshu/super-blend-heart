<script setup>
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import { getConfigPackCapability, patchConfigPackCapability } from "../../api";
import { config } from "../../copy/consoleHelp.js";
import ExplainFold from "../console/ExplainFold.vue";
import FieldHint from "../console/FieldHint.vue";

const props = defineProps({
  pack: { type: Object, required: true },
  capId: { type: String, default: "" },
});

const emit = defineEmits(["update:capId", "updated"]);

const router = useRouter();
const override = ref(null);
const loading = ref(false);
const savingKey = ref("");

const caps = computed(() => props.pack?.capabilities || []);

const selectedCap = computed(() =>
  props.capId ? caps.value.find((c) => c.id === props.capId) : null,
);

function packSwitchOn(row) {
  return typeof row.packMount === "boolean" ? row.packMount : row.globalDefault;
}

function goCap(id) {
  emit("update:capId", id);
}

function backToList() {
  emit("update:capId", "");
}

async function toggleCap(row, layer, enabled) {
  savingKey.value = `${row.id}:${layer}`;
  try {
    const result = await patchConfigPackCapability(props.pack.id, row.id, { layer, enabled });
    ElMessage.success("已保存 · 请新开一次对话后生效");
    emit("updated", result);
  } catch (e) {
    ElMessage.error(e?.body?.error || e?.message || "保存失败");
  } finally {
    savingKey.value = "";
  }
}

async function loadOverride() {
  if (!props.capId || !props.pack?.id) {
    override.value = null;
    return;
  }
  loading.value = true;
  try {
    override.value = await getConfigPackCapability(props.pack.id, props.capId);
  } finally {
    loading.value = false;
  }
}

watch(() => [props.pack?.id, props.capId], loadOverride, { immediate: true });
</script>

<template>
  <div v-if="!capId" class="pack-detail-panel">
    <ExplainFold title="能力详情 · 说明">
      <p>{{ config.packs.capListIntro }}</p>
    </ExplainFold>
    <div class="cap-toolbar">
      <el-button link type="primary" @click="router.push('/config/platform')">平台能力（全局） →</el-button>
      <FieldHint html="保存后写入 <code>registry/system-capabilities.yaml</code> · <code>capabilities.*.default</code>" />
    </div>
    <el-table :data="caps" row-class-name="cap-row" @row-click="(row) => goCap(row.id)">
      <el-table-column label="能力" min-width="200">
        <template #default="{ row }">
          <strong>{{ row.title }}</strong>
          <div class="cap-sub">{{ row.id }}</div>
          <div class="cap-sub">{{ row.summary }}</div>
        </template>
      </el-table-column>
      <el-table-column label="平台默认" width="130">
        <template #default="{ row }">
          <div class="cap-mount-cell" @click.stop>
            <el-switch
              :model-value="row.globalDefault"
              :loading="savingKey === `${row.id}:global`"
              inline-prompt
              active-text="开"
              inactive-text="关"
              @change="(v) => toggleCap(row, 'global', v)"
            />
          </div>
        </template>
      </el-table-column>
      <el-table-column label="本 Pack" width="130">
        <template #default="{ row }">
          <div class="cap-mount-cell" @click.stop>
            <el-switch
              :model-value="packSwitchOn(row)"
              :loading="savingKey === `${row.id}:pack`"
              inline-prompt
              active-text="开"
              inactive-text="关"
              @change="(v) => toggleCap(row, 'pack', v)"
            />
          </div>
        </template>
      </el-table-column>
      <el-table-column label="实际运行" width="110">
        <template #default="{ row }">
          <strong>{{ row.effective ? "✓ 运行中" : "✗ 未运行" }}</strong>
        </template>
      </el-table-column>
      <el-table-column label="" width="100">
        <template #default="{ row }">
          <span class="cap-nav-link">
            {{ row.hasOverride ? "覆盖配置 →" : "查看 →" }}
          </span>
        </template>
      </el-table-column>
    </el-table>
  </div>

  <div v-else v-loading="loading" class="pack-detail-panel">
    <el-button link type="primary" @click="backToList">← 返回能力列表</el-button>
    <template v-if="selectedCap">
      <div class="cap-mount-grid">
        <label>平台默认</label>
        <div class="cap-mount-cell" @click.stop>
          <el-switch
            :model-value="selectedCap.globalDefault"
            :loading="savingKey === `${selectedCap.id}:global`"
            inline-prompt
            active-text="开"
            inactive-text="关"
            @change="(v) => toggleCap(selectedCap, 'global', v)"
          />
          <FieldHint html="保存后写入 registry/system-capabilities.yaml → capabilities.<id>.default" />
        </div>
        <label>本 Pack 挂载</label>
        <div class="cap-mount-cell" @click.stop>
          <el-switch
            :model-value="packSwitchOn(selectedCap)"
            :loading="savingKey === `${selectedCap.id}:pack`"
            inline-prompt
            active-text="开"
            inactive-text="关"
            @change="(v) => toggleCap(selectedCap, 'pack', v)"
          />
          <FieldHint html="Pack 显式 true/false 覆盖平台 default · packs/&lt;id&gt;/system-capabilities.yaml" />
        </div>
        <label>实际运行</label>
        <div>
          <strong>{{ selectedCap.effective ? "✓ 运行中" : "✗ 未运行" }}</strong>
        </div>
      </div>

      <template v-if="capId === 'weak_continuation'">
        <el-button link type="primary" class="cap-link" @click="router.push('/config/platform?tab=weak_continuation')">
          平台能力 · 空闲提醒 · 全局参数 →
        </el-button>
        <p v-if="!selectedCap.effective" class="cap-warn">未挂载 · 开启本 Pack 后可编辑话术覆盖。</p>
        <el-descriptions v-if="override" :column="1" border>
          <el-descriptions-item label="平台默认文案">
            <pre class="cap-pre">{{ override.globalNudge || "（无）" }}</pre>
          </el-descriptions-item>
          <el-descriptions-item label="本 Pack 文案">
            <pre class="cap-pre">{{ override.packNudge || "（留空则沿用平台默认）" }}</pre>
            <div class="cap-file-hint">{{ override.packFileRel }}</div>
          </el-descriptions-item>
        </el-descriptions>
      </template>

      <template v-else-if="capId === 'compaction_preserve'">
        <el-button link type="primary" class="cap-link" @click="router.push('/config/platform?tab=compaction_preserve')">
          平台能力 · 压缩保全 · 全局参数 →
        </el-button>
        <p v-if="!selectedCap.effective" class="cap-warn">未挂载 · 开启本 Pack 后可编辑覆盖。</p>
        <template v-if="override">
          <h4 class="cap-section">全局 default</h4>
          <pre class="cap-pre cap-pre-scroll">{{ override.globalContent || "（无）" }}</pre>
          <h4 class="cap-section">Pack 覆盖</h4>
          <pre class="cap-pre cap-pre-scroll">{{ override.packContent || "（未建文件，沿用全局）" }}</pre>
          <div class="cap-file-hint">{{ override.packFileRel }}</div>
        </template>
      </template>

      <template v-else>
        <h3 class="cap-section">{{ selectedCap.title }}</h3>
        <p class="cap-note">{{ override?.note }}</p>
        <el-button link type="primary" @click="router.push('/config/platform?tab=proximity_agents')">平台能力 · 就近读规范 →</el-button>
      </template>
    </template>
  </div>
</template>

<style scoped>
@import "../../styles/console-help.css";

.cap-sub {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  margin-top: 4px;
}

.cap-toolbar {
  margin: 12px 0;
}

.cap-mount-cell {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.cap-nav-link {
  color: var(--el-color-primary);
  font-size: 12px;
}

.cap-mount-grid {
  display: grid;
  grid-template-columns: 120px 1fr;
  gap: 12px;
  align-items: start;
  margin: 16px 0;
  font-size: 13px;
}

.cap-mount-grid label {
  color: var(--el-text-color-secondary);
  padding-top: 4px;
}

.cap-link {
  margin: 12px 0;
}

.cap-warn {
  font-size: 12px;
  color: var(--el-color-warning);
  margin-bottom: 12px;
}

.cap-pre {
  margin: 0;
  white-space: pre-wrap;
  font-size: 11px;
}

.cap-pre-scroll {
  max-height: 200px;
  overflow: auto;
}

.cap-section {
  font-size: 13px;
  margin: 16px 0 8px;
}

.cap-file-hint,
.cap-note {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  margin-top: 6px;
  line-height: 1.65;
}

:deep(.cap-row) {
  cursor: pointer;
}
</style>
