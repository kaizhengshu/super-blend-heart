<script setup>

import { computed, nextTick, onMounted, ref, watch } from "vue";

import { useRoute, useRouter } from "vue-router";

import { getPlatformConfig } from "../api";

import { config } from "../copy/consoleHelp.js";

import ExplainFold from "../components/console/ExplainFold.vue";

import PlatformCapDiagram from "../components/platform/PlatformCapDiagram.vue";

import PlatformCapDetail from "../components/platform/PlatformCapDetail.vue";



const route = useRoute();

const router = useRouter();

const loading = ref(true);

const data = ref(null);

const detailRef = ref(null);

const detailPanelRef = ref(null);



const validTabIds = computed(() => {

  const caps = (data.value?.capabilities || []).map((c) => c.id);

  return ["overview", ...caps];

});



const selectedId = computed({

  get() {

    const t = String(route.query.tab || "overview");

    return validTabIds.value.includes(t) ? t : "overview";

  },

  set(id) {

    router.replace({ path: "/config/platform", query: id === "overview" ? {} : { tab: id } });

  },

});



async function load() {

  loading.value = true;

  try {

    data.value = await getPlatformConfig();

  } finally {

    loading.value = false;

  }

}



function scrollToDetail() {

  nextTick(() => {

    detailRef.value?.scrollIntoView({ behavior: "smooth", block: "start" });

  });

}



function onSelect(id) {

  selectedId.value = id;

  scrollToDetail();

}



function onViewSource(id) {

  selectedId.value = id;

  nextTick(() => {

    detailPanelRef.value?.openSource?.();

    scrollToDetail();

  });

}



watch(

  () => route.query.tab,

  () => {

    if (route.query.tab && route.query.tab !== "overview") {

      scrollToDetail();

    }

  },

);



onMounted(load);

</script>



<template>

  <div v-loading="loading">

    <ExplainFold :title="config.platform.title">

      <p>{{ config.platform.intro }}</p>

      <p>本页只读展示；请在仓库编辑 control/ 下对应 yaml 并提交。</p>

    </ExplainFold>



    <PlatformCapDiagram

      v-if="data"

      :capabilities="data.capabilities || []"

      :selected-id="selectedId"

      :catalog-rel="data.catalogFile?.rel || 'registry/system-capabilities.yaml'"

      :catalog-file="data.catalogFile"

      @select="onSelect"

      @view-source="onViewSource"

    />



    <div ref="detailRef">

      <PlatformCapDetail ref="detailPanelRef" :selected-id="selectedId" :data="data" />

    </div>

  </div>

</template>



<style scoped>

@import "../styles/console-help.css";

</style>

