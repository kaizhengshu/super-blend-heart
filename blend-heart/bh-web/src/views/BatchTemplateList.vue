<script setup>
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { getBatchTemplates } from "../api";

const router = useRouter();
const loading = ref(true);
const templates = ref({ platform: [], custom: [] });

async function load() {
  loading.value = true;
  try {
    templates.value = await getBatchTemplates();
  } finally {
    loading.value = false;
  }
}

function viewDetail(tpl) {
  router.push(`/batch/templates/${encodeURIComponent(tpl.id)}`);
}

function editCustom(tpl) {
  router.push(`/batch/templates/${encodeURIComponent(tpl.id)}/edit`);
}

function createJob(tpl) {
  router.push({ path: "/batch/jobs/new", query: { fromTemplate: tpl.id } });
}

function createCustom() {
  router.push("/batch/templates/new");
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <el-alert type="info" :closable="false" show-icon style="margin-bottom: 16px">
      任务模板定义「做什么 + 何时执行」；不含研发Id。Pack 在创建「我的任务」时再选。
    </el-alert>

    <h3 style="margin: 0 0 12px">底座模板</h3>
    <el-row :gutter="12" style="margin-bottom: 24px">
      <el-col v-for="tpl in templates.platform" :key="tpl.id" :span="8">
        <el-card shadow="hover">
          <div style="display: flex; justify-content: space-between; align-items: start">
            <div>
              <strong>{{ tpl.name }}</strong>
              <el-tag size="small" style="margin-left: 8px">底座</el-tag>
            </div>
          </div>
          <p style="font-size: 13px; color: #666; margin: 8px 0">{{ tpl.kind }} · {{ tpl.schedule || "—" }}</p>
          <div style="display: flex; gap: 8px; flex-wrap: wrap">
            <el-button size="small" @click="viewDetail(tpl)">查看</el-button>
            <el-button size="small" type="primary" plain @click="createJob(tpl)">创建任务</el-button>
          </div>
        </el-card>
      </el-col>
    </el-row>

    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px">
      <h3 style="margin: 0">自定义模板</h3>
      <el-button type="primary" @click="createCustom">新建自定义模板</el-button>
    </div>
    <el-row :gutter="12">
      <el-col v-for="tpl in templates.custom" :key="tpl.id" :span="8">
        <el-card shadow="hover">
          <strong>{{ tpl.name }}</strong>
          <el-tag size="small" type="warning" style="margin-left: 8px">自定义</el-tag>
          <p style="font-size: 13px; color: #666; margin: 8px 0">{{ tpl.desc || tpl.kind }}</p>
          <div style="display: flex; gap: 8px">
            <el-button size="small" @click="viewDetail(tpl)">查看</el-button>
            <el-button size="small" @click="editCustom(tpl)">编辑</el-button>
            <el-button size="small" type="primary" plain @click="createJob(tpl)">创建任务</el-button>
          </div>
        </el-card>
      </el-col>
    </el-row>
    <el-empty v-if="!loading && !templates.custom.length" description="暂无自定义模板" />
  </div>
</template>
