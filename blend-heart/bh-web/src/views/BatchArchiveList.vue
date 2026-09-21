<script setup>
import { onMounted, ref } from "vue";
const rows = ref([]); const loading = ref(true);
onMounted(async () => { try { rows.value = (await fetch("/api/v1/batch/archives").then((r) => r.json())).archives || []; } finally { loading.value = false; } });
</script>
<template><div v-loading="loading" class="page"><h1>归档中心</h1><p class="muted">每类保留最近 100 条执行历史，旧记录和全部产物归档在此。</p><el-empty v-if="!loading&&!rows.length" description="暂无归档记录"/><el-table v-else :data="rows" stripe><el-table-column prop="id" label="执行编号"/><el-table-column prop="jobId" label="任务"/><el-table-column prop="status" label="结果"/><el-table-column prop="archivePath" label="归档位置"/></el-table></div></template>
