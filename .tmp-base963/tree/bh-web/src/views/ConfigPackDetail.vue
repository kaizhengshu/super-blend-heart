<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getConfigPack } from "../api";
import PackConfigInfoTab from "../components/pack/PackConfigInfoTab.vue";
import PackCapDetailsTab from "../components/pack/PackCapDetailsTab.vue";
import PackDocIndexTab from "../components/pack/PackDocIndexTab.vue";
import PackUsageTab from "../components/pack/PackUsageTab.vue";

const route = useRoute();
const router = useRouter();
const loading = ref(true);
const pack = ref(null);

const activeTab = computed({
  get() {
    const t = route.query.tab;
    if (t === "cap-details" || t === "doc-index" || t === "usage") return t;
    return "info";
  },
  set(tab) {
    const q = { ...route.query, tab };
    if (tab !== "cap-details") delete q.cap;
    router.replace({ query: q });
  },
});

const usagePath = computed(() => pack.value?.usageNote || null);

const capId = computed({
  get() {
    return activeTab.value === "cap-details" ? String(route.query.cap || "") : "";
  },
  set(cap) {
    const q = { ...route.query, tab: "cap-details" };
    if (cap) q.cap = cap;
    else delete q.cap;
    router.replace({ query: q });
  },
});

async function load() {
  loading.value = true;
  try {
    pack.value = await getConfigPack(route.params.id);
  } finally {
    loading.value = false;
  }
}

function onCapUpdated(result) {
  if (result?.capabilities && pack.value) {
    pack.value = {
      ...pack.value,
      capabilities: result.capabilities,
      capSummary: result.capSummary,
    };
  } else {
    load();
  }
}

watch(() => route.params.id, load);
onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <el-button link type="primary" @click="router.push('/config/packs')">← pack列表</el-button>
    <template v-if="pack">
      <div class="pack-detail-panel" style="margin-top: 12px">
        <h3 style="margin: 0 0 12px">
          {{ pack.label }}
          <code style="font-weight: normal; font-size: 12px; color: var(--el-text-color-secondary)">{{ pack.id }}</code>
        </h3>
        <el-tabs v-model="activeTab">
          <el-tab-pane label="配置文件" name="info">
            <PackConfigInfoTab :pack="pack" />
          </el-tab-pane>
          <el-tab-pane label="能力详情" name="cap-details">
            <PackCapDetailsTab
              :pack="pack"
              :cap-id="capId"
              @update:cap-id="capId = $event"
              @updated="onCapUpdated"
            />
          </el-tab-pane>
          <el-tab-pane label="参考文档管理" name="doc-index">
            <PackDocIndexTab :pack-id="pack.id" />
          </el-tab-pane>
          <el-tab-pane label="使用说明" name="usage">
            <PackUsageTab :pack-id="pack.id" :usage-path="usagePath" />
          </el-tab-pane>
        </el-tabs>
      </div>
    </template>
    <el-empty v-else-if="!loading" description="Pack 不存在" />
  </div>
</template>

<style scoped>
@import "../styles/console-help.css";
</style>
