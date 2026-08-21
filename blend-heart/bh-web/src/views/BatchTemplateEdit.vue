<script setup>
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { ElMessage } from "element-plus";
import {
  createCustomTemplate,
  getBatchPacks,
  getBatchTemplates,
  updateCustomTemplate,
  deleteCustomTemplate,
} from "../api";
import { batch, SKILL_PATH_EXAMPLE } from "../copy/consoleHelp.js";
import ExplainFold from "../components/console/ExplainFold.vue";
import FieldHint from "../components/console/FieldHint.vue";
import CronHint from "../components/console/CronHint.vue";

const route = useRoute();
const router = useRouter();
const isNew = computed(() => route.path.endsWith("/new"));
const isPlatform = ref(false);
const saving = ref(false);
const packs = ref([]);

const form = ref({
  id: "",
  name: "",
  desc: "",
  kind: "workflow",
  packId: "bh-dev-assist",
  agentId: "build",
  continue: false,
  prompt: "",
  schedule: "0 4 * * *",
  maxRetries: 3,
  timeoutMs: null,
  sessionMode: "new",
  sessionId: "",
  skillPathsText: "",
});

async function load() {
  const [p, t] = await Promise.all([getBatchPacks(), getBatchTemplates()]);
  packs.value = p.packs || [];
  if (isNew.value) {
    form.value.id = `tpl-${Date.now().toString(36).slice(-6)}`;
    return;
  }
  const id = route.params.id;
  const plat = t.platform?.find((x) => x.id === id);
  if (plat) {
    isPlatform.value = true;
    fill(plat);
    return;
  }
  const custom = t.custom?.find((x) => x.id === id);
  if (custom) fill(custom);
}

function fill(tpl) {
  form.value = {
    id: tpl.id,
    name: tpl.name || "",
    desc: tpl.desc || "",
    kind: tpl.kind || "workflow",
    packId: tpl.packId || "bh-dev-assist",
    agentId: tpl.agentId || "build",
    continue: tpl.continue === true,
    prompt: tpl.prompt || "",
    schedule: tpl.schedule || "0 4 * * *",
    maxRetries: tpl.maxRetries ?? 3,
    timeoutMs: tpl.timeoutMs,
    sessionMode: tpl.sessionMode || "new",
    sessionId: tpl.sessionId || "",
    skillPathsText: (tpl.skillPaths || []).join("\n"),
  };
}

function bodyFromForm() {
  const body = {
    id: form.value.id,
    name: form.value.name,
    desc: form.value.desc || undefined,
    kind: form.value.kind,
    prompt: form.value.prompt,
    schedule: form.value.schedule,
    maxRetries: Number(form.value.maxRetries),
    timeoutMs: form.value.timeoutMs,
    sessionMode: form.value.sessionMode,
    sessionId: form.value.sessionId || undefined,
    continue: form.value.continue || undefined,
  };
  if (form.value.kind === "prompt") {
    body.agentId = form.value.agentId;
    body.skillPaths = form.value.skillPathsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  } else {
    body.packId = form.value.packId;
  }
  return body;
}

async function save() {
  if (isPlatform.value) return;
  saving.value = true;
  try {
    const body = bodyFromForm();
    if (isNew.value) await createCustomTemplate(body);
    else await updateCustomTemplate(form.value.id, body);
    ElMessage.success("已保存");
    router.push(`/batch/templates/${encodeURIComponent(form.value.id)}`);
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

async function remove() {
  saving.value = true;
  try {
    await deleteCustomTemplate(form.value.id);
    ElMessage.success("已删除");
    router.push("/batch/templates");
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <el-button link type="primary" @click="router.push('/batch/templates')">← 任务模板</el-button>
    <h2 style="margin: 12px 0">{{ isNew ? "新建自定义模板" : "编辑模板" }}</h2>

    <ExplainFold :title="batch.templateEdit.title">
      <p>{{ batch.templateEdit.intro }}</p>
    </ExplainFold>

    <el-alert v-if="isPlatform" type="warning" :closable="false" style="margin-bottom: 12px">
      底座模板只读 — 可另建自定义模板或走 PR 改底座定义
    </el-alert>

    <FieldHint v-else style="margin-bottom: 12px" :html="batch.templateEdit.noTopicId" />

    <el-form label-width="120px" style="max-width: 720px">
      <el-divider content-position="left">① 做什么</el-divider>
      <el-form-item label="ID"><el-input v-model="form.id" :disabled="!isNew || isPlatform" /></el-form-item>
      <el-form-item label="名称">
        <el-input
          v-model="form.name"
          :disabled="isPlatform"
          :placeholder="batch.templateEdit.namePlaceholder"
        />
      </el-form-item>
      <el-form-item label="描述">
        <el-input
          v-model="form.desc"
          :disabled="isPlatform"
          :placeholder="batch.templateEdit.descPlaceholder"
        />
      </el-form-item>
      <el-form-item label="类型">
        <el-select v-model="form.kind" :disabled="isPlatform">
          <el-option label="Pack 任务" value="workflow" />
          <el-option label="提示词任务" value="prompt" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="form.kind === 'workflow'" label="Pack">
        <el-select v-model="form.packId" :disabled="isPlatform">
          <el-option v-for="p in packs" :key="p.id" :label="p.label" :value="p.id" />
        </el-select>
        <FieldHint :html="batch.templateEdit.packHint" />
      </el-form-item>
      <el-form-item v-else label="Agent">
        <el-input v-model="form.agentId" :disabled="isPlatform" />
      </el-form-item>
      <el-form-item v-if="form.kind === 'prompt'" label="SkillPaths">
        <el-input
          v-model="form.skillPathsText"
          type="textarea"
          :rows="5"
          :disabled="isPlatform"
          :placeholder="SKILL_PATH_EXAMPLE"
          style="font-family: ui-monospace, monospace; font-size: 12px"
        />
        <FieldHint :html="batch.jobEdit.skillPathsHint" />
      </el-form-item>
      <el-form-item label="提示词">
        <el-input v-model="form.prompt" type="textarea" :rows="5" :disabled="isPlatform" />
        <FieldHint :html="batch.jobEdit.promptHint" />
      </el-form-item>
      <el-form-item v-if="form.kind === 'workflow'" label="续跑">
        <el-switch v-model="form.continue" :disabled="isPlatform" />
        <FieldHint :html="batch.jobEdit.continueHint" />
      </el-form-item>

      <el-divider content-position="left">② 何时执行</el-divider>
      <el-form-item label="Cron">
        <el-input v-model="form.schedule" :disabled="isPlatform" />
        <CronHint :schedule="form.schedule" />
      </el-form-item>
      <el-form-item label="重试">
        <el-input-number v-model="form.maxRetries" :min="0" :disabled="isPlatform" />
      </el-form-item>
      <el-form-item label="超时(ms)">
        <el-input v-model="form.timeoutMs" :disabled="isPlatform" placeholder="null=不限" />
        <FieldHint :html="batch.jobEdit.timeoutHint" />
      </el-form-item>
      <el-form-item label="会话">
        <el-select v-model="form.sessionMode" :disabled="isPlatform">
          <el-option :label="batch.fields.sessionNew" value="new" />
          <el-option :label="batch.fields.sessionBind" value="bind" />
        </el-select>
        <FieldHint :html="batch.fields.session" />
      </el-form-item>
      <el-form-item v-if="form.sessionMode === 'bind'" label="sessionId">
        <el-input
          v-model="form.sessionId"
          :disabled="isPlatform"
          :placeholder="batch.fields.sessionIdPlaceholder"
        />
      </el-form-item>

      <el-form-item v-if="!isPlatform">
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
        <el-button v-if="!isNew" type="danger" plain @click="remove">删除</el-button>
      </el-form-item>
    </el-form>
  </div>
</template>
