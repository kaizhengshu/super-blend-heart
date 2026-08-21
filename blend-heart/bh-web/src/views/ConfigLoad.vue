<script setup>
import { onMounted, ref } from "vue";
import { ElMessage } from "element-plus";
import { getPackLoadConfig, patchPackLoadConfig } from "../api";
import { config } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";
import FieldHint from "../components/console/FieldHint.vue";

const loading = ref(true);
const saving = ref(false);
const configData = ref(null);
const disabledPacks = ref([]);

async function load() {
  loading.value = true;
  try {
    configData.value = await getPackLoadConfig();
    disabledPacks.value = [...(configData.value.disabledPacks || [])];
  } finally {
    loading.value = false;
  }
}

async function save() {
  saving.value = true;
  try {
    configData.value = await patchPackLoadConfig({
      disabledPacks: disabledPacks.value,
    });
    ElMessage.success("已保存 — 须新开 session 才生效");
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <ExplainFold :title="config.load.title">
      <p>{{ config.load.intro }}</p>
      <p>修改 disabled_packs 后须<strong>新开 session</strong> 才生效。</p>
    </ExplainFold>

    <el-form v-if="configData" label-width="140px" style="max-width: 560px">
      <el-form-item label="当前 Pack">
        <el-input :model-value="configData.activePack" disabled />
        <FieldHint :html="config.load.activePack" />
      </el-form-item>
      <el-form-item label="禁用 Pack">
        <el-select v-model="disabledPacks" multiple style="width: 100%">
          <el-option v-for="p in configData.availablePacks" :key="p.id" :label="p.label" :value="p.id" />
        </el-select>
        <FieldHint :html="config.load.disabledPacks" />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </el-form-item>
    </el-form>
  </div>
</template>
