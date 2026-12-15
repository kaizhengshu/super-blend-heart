<script setup>
import { computed, ref } from "vue";
import { config } from "../../copy/consoleHelp.js";

const props = defineProps({
  capabilities: { type: Array, default: () => [] },
  selectedId: { type: String, default: "overview" },
  catalogRel: { type: String, default: "registry/system-capabilities.yaml" },
  catalogFile: { type: Object, default: null },
});

const emit = defineEmits(["select", "view-source"]);

const filter = ref("");

const filteredCaps = computed(() => {
  const q = filter.value.trim().toLowerCase();
  if (!q) return props.capabilities;
  return props.capabilities.filter((cap) => {
    const hay = [
      cap.id,
      cap.title,
      cap.registrySummary,
      cap.summary,
      cap.paramFile,
      cap.implFile,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
});

function defaultLabel(on) {
  return on ? "default 开" : "default 关";
}

function sourceRel(cap) {
  if (cap.paramFile) return cap.paramFile;
  if (cap.implFile) return cap.implFile;
  return props.catalogRel;
}

function rowClass({ row }) {
  return row.id === props.selectedId ? "platform-cap-row-active" : "";
}

function onRowClick(row) {
  emit("select", row.id);
}

function onViewHubSource(event) {
  event.stopPropagation();
  emit("view-source", "overview");
}

function onViewCapSource(event, row) {
  event.stopPropagation();
  emit("view-source", row.id);
}
</script>

<template>
  <div class="platform-diagram">
    <h3 class="platform-diagram-title">{{ config.platform.diagramTitle }}</h3>
    <div class="platform-diagram-outer platform-tree">
      <section class="platform-tier platform-tier-master">
        <span class="platform-tier-badge platform-tier-badge-master">总</span>
        <div class="platform-tier-body">
          <p class="platform-tier-caption">{{ config.platform.masterCaption }}</p>
          <div
            class="platform-hub arch-box arch-box-route"
            :class="{ active: selectedId === 'overview' }"
            role="button"
            tabindex="0"
            @click="emit('select', 'overview')"
            @keydown.enter="emit('select', 'overview')"
          >
            <div class="platform-hub-main">
              <strong>{{ catalogRel }}</strong>
              <span>{{ config.platform.hubSubtitle }}</span>
            </div>
            <el-button link type="primary" size="small" @click="onViewHubSource">
              查看源文件
            </el-button>
          </div>
        </div>
      </section>

      <div class="platform-tree-branch" aria-hidden="true">
        <div class="platform-tree-stem" />
        <span class="platform-tree-branch-label">{{ config.platform.branchCaption }}</span>
      </div>

      <section class="platform-tier platform-tier-children">
        <span class="platform-tier-badge platform-tier-badge-child">分</span>
        <div class="platform-tier-body platform-children-panel">
          <p class="platform-tier-caption">{{ config.platform.childCaption }}</p>
          <el-input
            v-model="filter"
            class="platform-cap-filter"
            placeholder="筛选 id / 名称 / 说明"
            clearable
            size="small"
          />
          <el-table
            :data="filteredCaps"
            size="small"
            stripe
            max-height="320"
            :row-class-name="rowClass"
            @row-click="onRowClick"
          >
            <el-table-column prop="title" label="能力" width="112" />
            <el-table-column prop="id" label="id" width="156">
              <template #default="{ row }">
                <code>{{ row.id }}</code>
              </template>
            </el-table-column>
            <el-table-column label="说明" min-width="180" show-overflow-tooltip>
              <template #default="{ row }">
                {{ row.registrySummary || row.summary || "—" }}
              </template>
            </el-table-column>
            <el-table-column label="default" width="96">
              <template #default="{ row }">
                <el-tag size="small" :type="row.default ? 'success' : 'info'">
                  {{ defaultLabel(row.default) }}
                </el-tag>
              </template>
            </el-table-column>
            <el-table-column label="源文件" min-width="160" show-overflow-tooltip>
              <template #default="{ row }">
                <code>{{ sourceRel(row) }}</code>
              </template>
            </el-table-column>
            <el-table-column label="" width="96" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" size="small" @click="onViewCapSource($event, row)">
                  查看源文件
                </el-button>
              </template>
            </el-table-column>
          </el-table>
          <p class="platform-cap-count">
            共 {{ capabilities.length }} 项
            <template v-if="filter.trim()"> · 筛选 {{ filteredCaps.length }} 项</template>
          </p>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.platform-hub {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.platform-hub-main {
  flex: 1;
  min-width: 0;
}

.platform-cap-filter {
  margin-bottom: 8px;
  max-width: 320px;
}

.platform-cap-count {
  margin: 8px 0 0;
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

:deep(.platform-cap-row-active > td) {
  background: var(--el-color-primary-light-9) !important;
}

:deep(.el-table__row) {
  cursor: pointer;
}
</style>
