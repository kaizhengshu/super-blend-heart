<script setup>
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getBatchTemplates, getWorkTypeTree, copyPlatformTemplateToCustom } from "../api";
import { cronHuman } from "../composables/useBatchTopic.js";
import { batch } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";
import TemplateRelatedJobsDialog from "../components/batch/TemplateRelatedJobsDialog.vue";

const route = useRoute();
const router = useRouter();
const loading = ref(true);
const tpl = ref(null);
const workTypeLabels = ref(new Map([["other", "其他"]]));
const relatedVisible = ref(false);

const isCustom = computed(() => tpl.value?.source === "custom");

async function load() {
  loading.value = true;
  try {
    const [data, typeData] = await Promise.all([getBatchTemplates(), getWorkTypeTree().catch(() => ({ tree: [] }))]);
    const labels = new Map([["other", "其他"]]);
    for (const group of typeData.tree || []) {
      labels.set(group.id, group.label);
      for (const child of group.children || []) labels.set(child.id, child.label);
    }
    workTypeLabels.value = labels;
    const id = route.params.id;
    tpl.value =
      data.platform?.find((t) => t.id === id) ||
      data.custom?.find((t) => t.id === id) ||
      null;
  } finally {
    loading.value = false;
  }
}

function typeLabel(type) {
  const id = String(type || "other");
  return workTypeLabels.value.get(id) || (id === "other" ? "其他" : `其他（${id}）`);
}

function createJob() {
  router.push({ path: "/batch/jobs/new", query: { fromTemplate: route.params.id } });
}
function createBaseJob() {
  router.push({ path: "/batch/jobs/new", query: { fromTemplate: route.params.id, scope: "base" } });
}

async function copyToMine() {
  try {
    await ElMessageBox.confirm(`确定把模板「${tpl.value?.name || ""}」复制到我的模板吗？`, "确认复制", { confirmButtonText: "复制", cancelButtonText: "取消", type: "info" });
  } catch { return; }
  try {
    await copyPlatformTemplateToCustom(tpl.value.id);
    ElMessage.success("已复制到我的模板");
  } catch (error) { ElMessage.error(error.message || "复制失败"); }
}

function kindLabel(tpl) {
  if (tpl?.kind === "script") return "脚本";
  if (tpl?.kind === "workflow") return "任务包（Pack）";
  return "提示词";
}

function sessionLabel(mode) {
  return mode === "bind" ? batch.fields.sessionBind : batch.fields.sessionNew;
}

onMounted(load);
</script>

<template>
  <div v-loading="loading">
    <el-button link type="primary" @click="router.push('/batch/templates')">← 任务模板</el-button>
    <template v-if="tpl">
      <ExplainFold :title="batch.templateDetail.title">
        <p>{{ isCustom ? batch.templateDetail.custom : batch.templateDetail.platform }}</p>
      </ExplainFold>

      <h2 style="margin: 12px 0">{{ tpl.name }}</h2>
      <p v-if="tpl.desc" style="color: #666; font-size: 13px; margin: 0 0 12px">{{ tpl.desc }}</p>

      <el-descriptions :column="2" border>
        <el-descriptions-item label="ID">{{ tpl.id }}</el-descriptions-item>
        <el-descriptions-item label="来源">{{ tpl.source === "custom" ? "自定义" : "底座" }}</el-descriptions-item>
        <el-descriptions-item label="管理范围">{{ tpl.scope === "base" ? "底座维护" : "我的模板" }}</el-descriptions-item>
        <el-descriptions-item label="分发方式">{{ tpl.distribution === "git" ? "代码仓库人工审核后分发" : "仅本地使用" }}</el-descriptions-item>
        <el-descriptions-item label="来源模板">{{ tpl.sourceTemplateId || "—" }}</el-descriptions-item>
        <el-descriptions-item label="工作分类">{{ typeLabel(tpl.type) }}</el-descriptions-item>
        <el-descriptions-item label="升级包">{{ isCustom ? "不随底座发布" : "随底座发布（任务可选带入）" }}</el-descriptions-item>
        <el-descriptions-item label="任务类型">{{ kindLabel(tpl) }}</el-descriptions-item>
        <el-descriptions-item label="任务包">{{ tpl.packId || "—" }}</el-descriptions-item>
        <el-descriptions-item v-if="tpl.kind === 'script'" label="脚本路径" :span="2">{{ tpl.scriptPath || "—" }}</el-descriptions-item>
        <el-descriptions-item v-else label="执行助手（Agent）">{{ tpl.agentId || tpl.agent || "—" }}</el-descriptions-item>
        <el-descriptions-item label="定时规则">
          {{ tpl.schedule || "—" }}
          <span v-if="tpl.schedule" class="cron-hint">{{ cronHuman(tpl.schedule) }}</span>
        </el-descriptions-item>
        <el-descriptions-item label="失败重试次数">{{ tpl.maxRetries ?? 3 }}</el-descriptions-item>
        <el-descriptions-item label="超时">{{ tpl.timeoutMs ?? "无限制" }}</el-descriptions-item>
        <el-descriptions-item v-if="tpl.kind !== 'script'" label="会话方式">{{ sessionLabel(tpl.sessionMode) }}</el-descriptions-item>
        <el-descriptions-item label="长期跟进研发任务">{{ tpl.continue ? "是" : "否" }}</el-descriptions-item>
        <el-descriptions-item v-if="tpl.kind !== 'script'" label="技能目录" :span="2">
          {{ (tpl.skillPaths || []).join(", ") || "—" }}
        </el-descriptions-item>
        <el-descriptions-item v-if="tpl.kind !== 'script'" label="任务提示词" :span="2">
          <pre style="white-space: pre-wrap; margin: 0">{{ tpl.prompt }}</pre>
        </el-descriptions-item>
      </el-descriptions>
      <div style="margin-top: 16px">
        <el-button v-if="tpl.visibility !== 'maintenance' && tpl.kind === 'prompt'" @click="router.push({path:'/flows/templates',query:{task:tpl.source+'-'+tpl.id}})">用于工作流</el-button>
        <el-button type="primary" @click="createJob">从此模板创建任务</el-button>
        <el-button @click="relatedVisible = true">查看关联任务</el-button>
        <el-button v-if="!isCustom" type="warning" plain @click="createBaseJob">创建底座维护任务</el-button>
        <el-button v-if="!isCustom" @click="copyToMine">复制到我的模板</el-button>
        <el-button @click="router.push(`/batch/templates/${tpl.id}/edit`)">编辑</el-button>
        <span v-if="!isCustom" style="font-size:12px;color:#e6a23c">（代码提交与分发由维护者人工控制）</span>
      </div>
    </template>
    <el-empty v-else-if="!loading" description="模板不存在" />
    <TemplateRelatedJobsDialog v-model="relatedVisible" :template="tpl" />
  </div>
</template>
