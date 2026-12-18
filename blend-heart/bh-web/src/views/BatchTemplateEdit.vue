<script setup>
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  createCustomTemplate,
  deletePlatformTemplate,
  getBatchAgents,
  getBatchPacks,
  getBatchTemplates,
  updateCustomTemplate,
  updatePlatformTemplate,
  deleteCustomTemplate,
  getWorkTypeTree,
  previewCron,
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
const agents = ref([]);
const workTypes = ref([]);
const cronPreview = ref(null);
async function checkCron() {
  try { cronPreview.value = await previewCron(form.value.schedule || ""); }
  catch (error) { cronPreview.value = { ok: false, error: error.message || "定时规则校验失败" }; }
}
function flattenWorkTypes(nodes, depth = 0, result = []) {
  for (const node of nodes || []) {
    if (node.enabled === false) continue;
    result.push({ id: node.id, label: node.label, depth, selectable: node.selectable !== false });
    flattenWorkTypes(node.children || [], depth + 1, result);
  }
  return result;
}
const selectableWorkTypes = computed(() => {
  const rows = flattenWorkTypes(workTypes.value);
  return rows.some((item) => String(item.id) === "other")
    ? rows
    : [...rows, { id: "other", label: "其他", depth: 0, selectable: true }];
});

const form = ref({
  id: "",
  name: "",
  desc: "",
  kind: "workflow",
  type: "other",
  packId: "chat",
  agentId: "build",
  scriptPath: "",
  continue: false,
  prompt: "",
  schedule: "0 4 * * *",
  maxRetries: 3,
  timeoutMs: null,
  sessionMode: "new",
  sessionId: "",
  skillPathsText: "",
  supervisorEnabled: false,
  notification: undefined,
});
const isScript = computed(() => form.value.kind === "script");

async function load() {
  const [p, ag, t] = await Promise.all([
    getBatchPacks(),
    getBatchAgents().catch(() => ({ agents: [] })),
    getBatchTemplates(),
  ]);
  packs.value = p.packs || [];
  agents.value = Array.isArray(ag.agents) ? ag.agents : [];
  if (isNew.value) {
    if (route.query.source === "platform") isPlatform.value = true;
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
    type: tpl.type || "other",
    packId: tpl.packId || "chat",
    agentId: tpl.agentId || "build",
    scriptPath: tpl.scriptPath || "",
    continue: tpl.continue === true,
    prompt: tpl.prompt || "",
    schedule: tpl.schedule || "0 4 * * *",
    maxRetries: tpl.maxRetries ?? 3,
    timeoutMs: tpl.timeoutMs,
    sessionMode: tpl.sessionMode || "new",
    sessionId: tpl.sessionId || "",
    skillPathsText: (tpl.skillPaths || []).join("\n"),
    notification: tpl.notification && typeof tpl.notification === "object" ? { ...tpl.notification } : undefined,
  };
}

function bodyFromForm() {
  const body = {
    id: form.value.id,
    name: form.value.name,
    desc: form.value.desc || undefined,
    kind: form.value.kind,
    type: form.value.type || "other",
    prompt: form.value.prompt,
    schedule: form.value.schedule,
    maxRetries: Number(form.value.maxRetries),
    timeoutMs: form.value.timeoutMs,
    sessionMode: form.value.sessionMode,
    sessionId: form.value.sessionId || undefined,
    continue: form.value.continue || undefined,
    supervisor: { enabled: form.value.supervisorEnabled === true },
    notification: form.value.notification,
  };
  if (form.value.kind === "script") {
    body.scriptPath = String(form.value.scriptPath || "").trim();
    delete body.supervisor;
    delete body.sessionMode;
    delete body.sessionId;
    delete body.continue;
  } else if (form.value.kind === "prompt") {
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
  saving.value = true;
  try {
    const body = bodyFromForm();
    if (isPlatform.value) await updatePlatformTemplate(form.value.id, body);
    else if (isNew.value) await createCustomTemplate(body);
    else await updateCustomTemplate(form.value.id, body);
    ElMessage.success("已保存");
    router.push(`/batch/templates/${encodeURIComponent(form.value.id)}`);
  } catch (e) {
    ElMessage.error(e.body?.error === "validation_failed" ? `保存失败：${e.message}` : e.message);
  } finally {
    saving.value = false;
  }
}

async function remove() {
  const confirmed = await ElMessageBox.confirm(
    isPlatform.value
      ? "删除后底座模板将从 control/batch/platform-templates.yaml 移除，并随升级包分发。确定删除？"
      : "确定删除该自定义模板？",
    "删除模板",
    { type: "warning", confirmButtonText: "删除", cancelButtonText: "取消" }
  ).catch(() => false);
  if (!confirmed) return;
  saving.value = true;
  try {
    if (isPlatform.value) await deletePlatformTemplate(form.value.id);
    else await deleteCustomTemplate(form.value.id);
    ElMessage.success("已删除");
    router.push("/batch/templates");
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    saving.value = false;
  }
}

onMounted(async () => {
  await load();
  try { workTypes.value = (await getWorkTypeTree()).tree || []; } catch { workTypes.value = []; }
});
</script>

<template>
  <div>
    <el-button link type="primary" @click="router.push('/batch/templates')">← 任务模板</el-button>
    <h2 style="margin: 12px 0">
      {{ isNew ? (isPlatform ? "新建底座模板" : "新建自定义模板") : "编辑模板" }}
    </h2>

    <ExplainFold :title="batch.templateEdit.title">
      <p>{{ batch.templateEdit.intro }}</p>
    </ExplainFold>

    <el-alert v-if="isPlatform" type="warning" :closable="false" style="margin-bottom: 12px">
      底座模板会随升级包分发给所有同事，修改请慎重
    </el-alert>

    <FieldHint v-else style="margin-bottom: 12px" :html="batch.templateEdit.noTopicId" />

    <el-form label-width="120px" style="max-width: 720px">
      <el-divider content-position="left">① 做什么</el-divider>
      <el-form-item label="ID" required><el-input v-model="form.id" :disabled="!isNew" /></el-form-item>
      <el-form-item label="名称" required>
        <el-input
          v-model="form.name"
          :placeholder="batch.templateEdit.namePlaceholder"
        />
      </el-form-item>
      <el-form-item label="描述">
        <el-input
          v-model="form.desc"
          :placeholder="batch.templateEdit.descPlaceholder"
        />
      </el-form-item>
      <el-form-item label="工作分类">
        <el-select v-model="form.type" filterable style="width: 100%" placeholder="选择工作分类">
          <el-option
            v-for="item in selectableWorkTypes"
            :key="item.id"
            :label="item.label"
            :value="item.id"
            :disabled="!item.selectable"
          >
            <span :style="{ paddingLeft: `${item.depth * 14}px`, color: item.selectable ? undefined : 'var(--el-text-color-placeholder)' }">{{ item.label }}</span>
          </el-option>
        </el-select>
        <FieldHint html="用于模板、任务和执行历史的分组筛选；历史无类型数据归为“其他”。" />
      </el-form-item>
      <el-form-item label="任务类型">
        <el-select v-model="form.kind" >
          <el-option label="任务包（Pack）" value="workflow" />
          <el-option label="提示词" value="prompt" />
          <el-option label="脚本" value="script" />
        </el-select>
      </el-form-item>
      <el-form-item v-if="form.kind === 'workflow'" label="任务包">
        <el-select v-model="form.packId" >
          <el-option v-for="p in packs" :key="p.id" :label="p.label" :value="p.id" />
        </el-select>
        <FieldHint :html="batch.templateEdit.packHint" />
      </el-form-item>
      <el-form-item v-if="form.kind === 'prompt'" label="执行助手（Agent）">
        <el-select v-model="form.agentId" filterable allow-create  style="width: 100%">
          <el-option v-for="a in agents" :key="a.id" :label="a.label" :value="a.id" />
        </el-select>
        <FieldHint html="提示词任务使用的 OpenCode Agent：内置 build / plan，其余来自 blend-heart 的 .opencode/agents，也可手动输入。" />
      </el-form-item>
      <el-form-item v-if="isScript" label="脚本路径">
        <el-input
          v-model="form.scriptPath"
          placeholder="tools/bh-platform-sim/scripts/xxx.mjs"
          style="font-family: ui-monospace, monospace; font-size: 12px"
        />
        <FieldHint html="相对 blend-heart 根目录；由 runner 直接 node 执行，脚本 stdout 作为执行结果。" />
      </el-form-item>
      <el-form-item v-if="form.kind === 'prompt'" label="技能目录">
        <el-input
          v-model="form.skillPathsText"
          type="textarea"
          :rows="5"
          :placeholder="SKILL_PATH_EXAMPLE"
          style="font-family: ui-monospace, monospace; font-size: 12px"
        />
        <FieldHint :html="batch.jobEdit.skillPathsHint" />
      </el-form-item>
      <el-form-item v-if="!isScript" label="任务提示词" required>
        <el-input v-model="form.prompt" type="textarea" :rows="5"  />
        <FieldHint :html="batch.jobEdit.promptHint" />
      </el-form-item>
      <el-form-item v-if="form.kind === 'workflow'" label="长期跟进研发任务">
        <el-switch v-model="form.continue"  />
        <FieldHint :html="batch.jobEdit.continueHint" />
      </el-form-item>

      <el-divider content-position="left">② 何时执行</el-divider>
      <el-form-item label="定时规则">
        <el-input v-model="form.schedule"  />
        <CronHint :schedule="form.schedule" />
        <div style="display:flex;gap:8px;align-items:center;margin-top:4px;">
          <el-button size="small" @click="checkCron">校验并预览最近 3 次</el-button>
          <span v-if="cronPreview?.ok" style="font-size:12px;color:#67c23a">{{ cronPreview.runs.map(r => r.local).join(" · ") }}</span>
          <span v-else-if="cronPreview" style="font-size:12px;color:#f56c6c">{{ cronPreview.error }}</span>
        </div>
      </el-form-item>
      <el-form-item label="失败重试次数">
        <el-input-number v-model="form.maxRetries" :min="0"  />
      </el-form-item>
      <el-form-item v-if="!isScript" label="融融监看">
        <el-switch v-model="form.supervisorEnabled" active-text="开" inactive-text="关" />
      </el-form-item>
      <el-form-item label="超时（毫秒）">
        <el-input v-model="form.timeoutMs"  placeholder="null=不限" />
        <FieldHint :html="batch.jobEdit.timeoutHint" />
      </el-form-item>
      <el-form-item v-if="!isScript" label="会话方式">
        <el-select v-model="form.sessionMode" >
          <el-option :label="batch.fields.sessionNew" value="new" />
          <el-option :label="batch.fields.sessionBind" value="bind" />
        </el-select>
        <FieldHint :html="batch.fields.session" />
      </el-form-item>
      <el-form-item v-if="!isScript && form.sessionMode === 'bind'" label="会话 Id">
        <el-input
          v-model="form.sessionId"
          :placeholder="batch.fields.sessionIdPlaceholder"
        />
      </el-form-item>

      <el-form-item>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
        <el-button v-if="!isNew" type="danger" plain @click="remove">删除</el-button>
      </el-form-item>
    </el-form>
  </div>
</template>

