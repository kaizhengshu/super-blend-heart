<script setup>
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { getConfigPacks } from "../api";
import { config } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";

const router = useRouter();
const loading = ref(true);
const packs = ref([]);

const PACK_BLURB = {
  chat: "直接说、当场改，不建题不绑流程",
  "bh-dev-assist": "跨系统交付：澄清→规格→计划→开工→交付，可交接",
  bmad: "需求/架构文档链：PRD→架构→Epic→Story，多角色偏审计",
  superpowers: "先想清楚再写码：brainstorm→计划→小步执行，TDD/子代理",
  mattpocock: "真工程技能集（grill/tdd/规格化）",
};

function packBlurb(row) {
  return PACK_BLURB[row.id] || row.label;
}

function packName(row) {
  // row.label 为 "名字 — 说明"；工作方式列只显示名字，避免与"说明"列重复
  const s = String(row.label ?? row.name ?? row.id ?? "").trim();
  const first = s.split(/\s*[—–-]\s*/)[0];
  return (first || s).trim();
}

function goDetail(row, tab) {
  const query = tab ? { tab } : undefined;
  router.push({ path: `/config/packs/${row.id}`, query });
}

async function load() {
  loading.value = true;
  try {
    const data = await getConfigPacks();
    packs.value = data.packs || [];
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <ExplainFold :title="config.packs.title">
      <p>{{ config.packs.intro }}</p>
    </ExplainFold>
    <el-table :data="packs" @row-click="(row) => goDetail(row)">
      <el-table-column label="工作方式" min-width="160">
        <template #default="{ row }"><strong>{{ packName(row) }}</strong></template>
      </el-table-column>
      <el-table-column label="说明" min-width="180">
        <template #default="{ row }">
          <span style="font-size: 12px; color: var(--el-text-color-secondary)">{{ packBlurb(row) }}</span>
        </template>
      </el-table-column>
      <el-table-column label="系统能力" width="120">
        <template #default="{ row }">
          <span style="font-size: 12px; color: var(--el-text-color-secondary)">{{ row.capSummary }}</span>
        </template>
      </el-table-column>
      <el-table-column label="参考文档" width="100">
        <template #default="{ row }">
          <el-button link type="primary" @click.stop="goDetail(row, 'doc-index')">
            {{ row.docIndexCount }} 条
          </el-button>
        </template>
      </el-table-column>
      <el-table-column label="" width="80">
        <template #default="{ row }">
          <el-button size="small" @click.stop="goDetail(row)">详情</el-button>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<style scoped>
:deep(.el-table__row) {
  cursor: pointer;
}
</style>
