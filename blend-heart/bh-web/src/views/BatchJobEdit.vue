<script setup>

import { computed, onMounted, ref, watch } from "vue";

import { useRoute, useRouter } from "vue-router";


import {

  createJob,

  patchJob,

  getJob,

  getBatchPacks,

  getBatchAgents,

  getBatchTemplates,

  getTopic,

  getTopics,

  getSystemsConfig,

  getCompanionConfig,

  getCompletionAsk,

  previewCron,
} from "../api";

import { enrollJobDefaults } from "../composables/useBatchTopic.js";
import { confirmMaintenanceDisable } from "../composables/maintenanceConfirmation.js";

import { batch, SKILL_PATH_EXAMPLE } from "../copy/consoleHelp.js";

import ExplainFold from "../components/console/ExplainFold.vue";

import FieldHint from "../components/console/FieldHint.vue";

import CronHint from "../components/console/CronHint.vue";

import CompletionAskBlock from "../components/console/CompletionAskBlock.vue";



const route = useRoute();

const router = useRouter();

const isNew = computed(() => route.path.endsWith("/new"));

const enrollTopic = computed(() => route.query.enrollTopic || "");

const fromTemplate = computed(() => route.query.fromTemplate || "");
const requestedScope = computed(() => route.query.scope === "base" ? "base" : "user");

const enrollLocked = computed(() => !!enrollTopic.value);

const cronPreview = ref(null);
async function checkCron() {
  try {
    const r = await previewCron(form.value.schedule || "");
    cronPreview.value = { ok: true, runs: r.runs || [] };
  } catch (e) {
    cronPreview.value = {
      ok: false,
      error: e?.message || "cron 表达式校验失败，请按「分 时 日 月 周」格式填写，例如 0 4 * * *",
    };
  }
}

const isWorkflow = computed(() => form.value.kind === "workflow");
const isScript = computed(() => form.value.kind === "script");
const isBaseJob = computed(() => form.value.scope === "base" || form.value.managedBy === "base" || form.value.baseProtection === true);



const saving = ref(false);
const originalJob = ref(null);

const packs = ref([]);

const agents = ref([]);

const enrollConflict = ref(null);

const recentTopics = ref([]);

const topicResolved = ref(false);

const topicError = ref("");

const resolvingTopic = ref(false);



const form = ref({

  id: "",

  name: "",

  kind: "workflow",
  type: "other",
  sourceTemplateId: "",
  scope: "user",
  managedBy: "user",
  visibility: "normal",
  baseProtection: false,

  packId: "chat",

  agentId: "build",

  topicId: "",

  continue: false,

  prompt: "",

  schedule: "0 4 * * *",

  maxRetries: 3,

  timeoutMs: null,

  sessionMode: "new",

  sessionId: "",

  skillPathsText: "",

  enabled: true,

  scriptPath: "",

  systemIds: [],

  supervisor: {
    enabled: false,
    function: "batch_supervisor",
    forceComplete: false,
  },
  closeJobOnSuccess: false,
  completionUserPrompt: "",
  notification: undefined,
  successNotification: { enabled: false, title: "", content: "" },

});



const systems = ref([]);

const companionFunctions = ref(["batch_supervisor"]);

const askMeta = ref({
  systemPrompt: "",
  defaultUserPrompt: "",
  globalUserPrompt: "",
});

const packLocked = computed(() => {
  if (enrollLocked.value) return true;

  if (!isWorkflow.value) return false;

  const tid = String(form.value.topicId || "").trim();

  return !!tid && topicResolved.value;

});



const packHint = computed(() => {

  if (packLocked.value) return batch.jobEdit.packLocked;

  if (fromTemplate.value && !String(form.value.topicId || "").trim()) {

    return batch.jobEdit.packFromTemplate;

  }

  return batch.jobEdit.packSelect;

});



async function loadRecentTopics() {

  try {

    const data = await getTopics({ limit: 5 });

    recentTopics.value = data.topics || [];

  } catch {

    recentTopics.value = [];

  }

}



function queryTopicSuggestions(queryString, cb) {

  const q = queryString.trim().toLowerCase();

  const list = recentTopics.value

    .filter((t) => {

      if (!q) return true;

      const id = String(t.id || "").toLowerCase();

      const title = String(t.title || "").toLowerCase();

      return id.includes(q) || title.includes(q);

    })

    .map((t) => ({

      value: t.id,

      label: t.title ? `${t.id} · ${t.title}` : t.id,

    }));

  cb(list);

}



async function resolveTopicFromInput() {

  const tid = String(form.value.topicId || "").trim();

  topicError.value = "";

  topicResolved.value = false;

  if (!tid) return true;

  resolvingTopic.value = true;

  try {

    const topic = await getTopic(tid);

    form.value.packId = topic.packId || topic.pack_id || form.value.packId;

    form.value.topicId = topic.id || tid;

    topicResolved.value = true;

    return true;

  } catch {

    topicError.value = batch.jobEdit.topicIdNotFound;

    topicResolved.value = false;

    return false;

  } finally {

    resolvingTopic.value = false;

  }

}



function onTopicSelect(item) {

  if (item?.value) form.value.topicId = item.value;

  resolveTopicFromInput();

}



watch(

  () => form.value.topicId,

  (val, prev) => {

    if (String(val || "").trim() !== String(prev || "").trim()) {

      topicResolved.value = false;

      topicError.value = "";

    }

    if (!String(val || "").trim()) {

      topicResolved.value = false;

      topicError.value = "";

    }

  },

);



async function load() {

  await loadRecentTopics();

  const [p, ag, sys, companion, ask] = await Promise.all([

    getBatchPacks(),

    getBatchAgents().catch(() => ({ agents: [] })),

    getSystemsConfig(),

    getCompanionConfig().catch(() => null),

    getCompletionAsk().catch(() => null),

  ]);

  packs.value = p.packs || [];

  agents.value = Array.isArray(ag.agents) ? ag.agents : [];

  systems.value = sys.rows || sys.systems || sys.items || [];

  const fnKeys = companion?.functions ? Object.keys(companion.functions) : [];

  companionFunctions.value = fnKeys.length ? fnKeys : ["batch_supervisor"];

  if (ask) {
    askMeta.value = {
      systemPrompt: ask.systemPrompt || "",
      defaultUserPrompt: ask.defaultUserPrompt || "",
      globalUserPrompt: ask.userPrompt || "",
    };
  }



  if (!isNew.value) {

    const job = await getJob(route.params.id);
    originalJob.value = job;

    fill(job);

    if (isWorkflow.value && String(form.value.topicId || "").trim()) {

      await resolveTopicFromInput();

    }

    return;

  }



  if (fromTemplate.value) {

    const tplData = await getBatchTemplates();

    const tpl =

      tplData.platform?.find((t) => t.id === fromTemplate.value) ||

      tplData.custom?.find((t) => t.id === fromTemplate.value);

    if (tpl) applyTemplate(tpl);

  }



  if (enrollTopic.value) {

    try {

      const topic = await getTopic(String(enrollTopic.value));

      Object.assign(form.value, enrollJobDefaults(enrollTopic.value, topic));

      topicResolved.value = true;

    } catch {

      Object.assign(form.value, enrollJobDefaults(enrollTopic.value, {}));

    }

  }

}



function applyTemplate(tpl) {

    form.value.name = tpl.name || form.value.name;
  form.value.type = tpl.type || "other";
  form.value.sourceTemplateId = tpl.id || "";
  form.value.scope = requestedScope.value;
  form.value.managedBy = requestedScope.value === "base" ? "base" : "user";
  form.value.visibility = requestedScope.value === "base" ? "maintenance" : "normal";
  form.value.baseProtection = requestedScope.value === "base";

  form.value.kind = tpl.kind || "workflow";

  form.value.packId = tpl.packId || form.value.packId;

  form.value.agentId = tpl.agentId || "build";

  form.value.continue = tpl.continue === true;

  form.value.prompt = tpl.prompt || "";

  form.value.schedule = tpl.schedule || form.value.schedule;

  form.value.maxRetries = tpl.maxRetries ?? 3;

  form.value.timeoutMs = tpl.timeoutMs;

  form.value.sessionMode = tpl.sessionMode || "new";

  form.value.sessionId = tpl.sessionId || "";

  form.value.skillPathsText = (tpl.skillPaths || []).join("\n");
  form.value.scriptPath = tpl.scriptPath || "";
  form.value.notification = tpl.notification && typeof tpl.notification === "object" ? { ...tpl.notification } : undefined;
  form.value.successNotification = { title: "", content: "", ...tpl.successNotification, enabled: false };

}



function fill(job) {

  form.value = {

    id: job.id,

    name: job.name || "",
    type: job.type || "other",
    sourceTemplateId: job.sourceTemplateId || "",
    scope: job.scope || "user",
    managedBy: job.managedBy || (job.scope === "base" ? "base" : "user"),
    visibility: job.visibility || (job.scope === "base" ? "maintenance" : "normal"),
    baseProtection: job.baseProtection === true || job.scope === "base",

    kind: job.kind || "workflow",

    packId: job.packId || "chat",

    agentId: job.agentId || "build",

    topicId: typeof job.topicId === "string" && job.topicId !== "[object Object]" ? job.topicId : "",

    continue: job.continue === true,

    prompt: job.prompt || "",

    schedule: job.schedule || "0 4 * * *",

    maxRetries: job.maxRetries ?? 3,

    timeoutMs: job.timeoutMs,

    sessionMode: job.sessionMode || "new",

    sessionId: job.sessionId || "",

    skillPathsText: Array.isArray(job.skillPaths)

      ? job.skillPaths.filter((s) => typeof s === "string").join("\n")

      : "",

    enabled: job.enabled !== false,

    scriptPath: job.scriptPath || "",

    systemIds: Array.isArray(job.systemIds) ? [...job.systemIds] : [],

    supervisor: job.supervisor
      ? {
          enabled: job.supervisor.enabled === true,
          function: job.supervisor.function || "batch_supervisor",
          forceComplete: job.supervisor.forceComplete === true,
        }
      : {
          enabled: false,
          function: "batch_supervisor",
          forceComplete: false,
        },
    closeJobOnSuccess: job.completionCheck?.closeJobOnSuccess === true,
    completionUserPrompt: job.completionCheck?.userPrompt || "",
    notification: job.notification && typeof job.notification === "object" ? { ...job.notification } : undefined,
    successNotification: { enabled: false, title: "", content: "", ...job.successNotification },

  };

}



function bodyFromForm() {

  const body = {

    ...form.value,

    maxRetries: Number(form.value.maxRetries),

    timeoutMs:

      form.value.timeoutMs === "" || form.value.timeoutMs === null

        ? null

        : Number(form.value.timeoutMs),

    sessionId: form.value.sessionId || undefined,

  };

  delete body.id;

  if (body.kind === "script") {

    delete body.packId;

    delete body.topicId;

    delete body.continue;

    delete body.agentId;

    delete body.skillPaths;

    delete body.prompt;

    body.scriptPath = String(form.value.scriptPath || "").trim();

  } else if (body.kind === "prompt") {

    delete body.packId;

    delete body.topicId;

    delete body.continue;

    delete body.scriptPath;

    body.skillPaths = String(form.value.skillPathsText || "")

      .split(/\r?\n/)

      .map((s) => s.trim())

      .filter(Boolean);

  } else {

    delete body.scriptPath;

    delete body.agentId;

    delete body.skillPaths;

    const topicId = String(body.topicId || "").trim();

    if (topicId && topicId !== "[object Object]") body.topicId = topicId;

    else delete body.topicId;

  }

  delete body.skillPathsText;

  delete body.closeJobOnSuccess;

  delete body.completionUserPrompt;

  const sup = form.value.supervisor || {};

  body.supervisor = {

    enabled: sup.enabled === true,

    function: sup.function || "batch_supervisor",

    forceComplete: sup.forceComplete === true,

  };

  const completionCheck = {

    ...(form.value.completionCheck && typeof form.value.completionCheck === "object"

      ? form.value.completionCheck

      : {}),

  };

  delete completionCheck.closeJobOnSuccess;

  if (form.value.closeJobOnSuccess === true) {

    completionCheck.closeJobOnSuccess = true;

  }

  const cup = String(form.value.completionUserPrompt || "").trim();

  if (cup) completionCheck.userPrompt = cup;

  else delete completionCheck.userPrompt;

  if (Object.keys(completionCheck).length) body.completionCheck = completionCheck;

  else delete body.completionCheck;

  if (body.kind === "script") {

    delete body.supervisor;

    delete body.completionCheck;

    delete body.continue;

  } else if (!body.continue) {

    body.continue = false;

  }

  return body;

}



function parseConflictJobId(message) {

  const m = String(message || "").match(/job\s+(\S+)\s+占用/);

  return m ? m[1] : "";

}



async function save() {

  if (form.value.successNotification.enabled &&
      (!form.value.successNotification.title.trim() || !form.value.successNotification.content.trim())) {
    ElMessage.error("开启通知后，请填写消息标题和内容");
    return;
  }

  if (isWorkflow.value && String(form.value.topicId || "").trim()) {

    const ok = await resolveTopicFromInput();

    if (!ok) {

      ElMessage.error(batch.jobEdit.topicIdNotFound);

      return;

    }

  }

  saving.value = true;

  enrollConflict.value = null;

  try {

    const body = bodyFromForm();
    if (originalJob.value && originalJob.value.enabled !== false && body.enabled === false) {
      const confirmation = await confirmMaintenanceDisable(originalJob.value);
      if (!confirmation) {
        form.value.enabled = true;
        return;
      }
      Object.assign(body, confirmation);
    }

    if (isNew.value) await createJob(body);

    else await patchJob(form.value.id, body);

    ElMessage.success(isBaseJob.value ? "底座维护任务已创建，已在下方底座维护区展示" : "已保存");

    router.push(isBaseJob.value ? "/batch/jobs?scope=base" : "/batch/jobs");

  } catch (e) {

    if (e.status === 422 && e.body?.error === "topic_already_enrolled") {

      const message = e.body.details?.[0]?.message || "该题已被其他续跑任务占用";

      enrollConflict.value = {

        message,

        jobId: parseConflictJobId(message),

      };

    }

    const j12 = e.body?.details?.find((d) => d.code === "J12");

    if (j12) topicError.value = j12.message || batch.jobEdit.topicIdNotFound;

    ElMessage.error(e.message);

  } finally {

    saving.value = false;

  }

}



onMounted(async () => {
  await load();
});

</script>



<template>

  <div>

    <el-button link type="primary" @click="router.push('/batch/jobs')">← 我的任务</el-button>

    <div class="bh-page-head"><h2>{{ isNew ? "新建定时任务" : "编辑任务" }}</h2></div>



    <ExplainFold :title="batch.jobEdit.title">

      <p v-if="fromTemplate">{{ batch.jobEdit.fromTemplate }}</p>

      <p v-if="isWorkflow">{{ batch.jobEdit.workflowIntro }}</p>

    </ExplainFold>



    <el-alert v-if="enrollLocked" type="info" :closable="false" style="margin-bottom: 12px">

      续跑 enroll：已锁定 workflow + continue + 研发Id（{{ batch.jobEdit.kindLocked }}）

    </el-alert>

    <el-alert v-if="enrollConflict" type="error" :closable="false" style="margin-bottom: 12px">

      {{ enrollConflict.message }}

      <el-button

        v-if="enrollConflict.jobId"

        link

        type="primary"

        style="margin-left: 8px"

        @click="router.push(`/batch/jobs/${encodeURIComponent(enrollConflict.jobId)}/edit`)"

      >

        编辑已有任务 →

      </el-button>

    </el-alert>



    <el-form class="job-edit-form" label-width="120px">

      <el-divider content-position="left">① 做什么</el-divider>

      <el-form-item v-if="!isNew" label="ID">

        <el-input :model-value="form.id" disabled />

        <FieldHint :html="batch.jobEdit.jobIdHint" />

      </el-form-item>

      <el-form-item label="名称"><el-input v-model="form.name" /></el-form-item>

      <el-form-item label="类型">

        <el-select v-model="form.kind" :disabled="enrollLocked">

          <el-option label="任务包任务" value="workflow" />

          <el-option label="提示词任务" value="prompt" />

          <el-option label="脚本任务" value="script" />

        </el-select>

        <FieldHint v-if="enrollLocked" :html="batch.jobEdit.kindLocked" />

      </el-form-item>

      <el-form-item v-if="isWorkflow" label="任务包">

        <el-select v-model="form.packId" :disabled="packLocked">

          <el-option v-for="p in packs" :key="p.id" :label="p.label" :value="p.id" />

        </el-select>

        <FieldHint :html="packHint" />

      </el-form-item>

      <el-form-item v-if="form.kind === 'prompt'" label="执行助手">

        <el-select v-model="form.agentId" filterable allow-create style="width: 100%">

          <el-option v-for="a in agents" :key="a.id" :label="a.label" :value="a.id" />

        </el-select>

        <FieldHint html="提示词任务使用的执行助手：内置 build / plan，其余来自融核的 .opencode/agents。" />

      </el-form-item>

      <el-form-item v-if="isScript" label="脚本路径">

        <el-input v-model="form.scriptPath" placeholder="tools/bh-platform-sim/scripts/xxx.mjs" style="font-family: ui-monospace, monospace; font-size: 12px" />

        <FieldHint html="相对 blend-heart 根目录；由 runner 直接 node 执行，脚本 stdout 作为执行结果。" />

      </el-form-item>

      <el-form-item

        v-if="isWorkflow"

        label="研发Id"

        :error="topicError"

      >

        <el-autocomplete

          v-model="form.topicId"

          :disabled="enrollLocked"

          :placeholder="batch.jobEdit.topicIdPlaceholder"

          :fetch-suggestions="queryTopicSuggestions"

          :trigger-on-focus="true"

          clearable

          style="width: 100%"

          value-key="value"

          @select="onTopicSelect"

          @blur="resolveTopicFromInput"

        >

          <template #default="{ item }">

            <span>{{ item.label || item.value }}</span>

          </template>

        </el-autocomplete>

        <FieldHint

          v-if="!topicError"

          :html="enrollLocked ? batch.jobEdit.topicIdLocked : batch.jobEdit.topicIdHint"

        />

        <span v-if="resolvingTopic" style="font-size: 12px; color: var(--el-text-color-secondary)">

          校验研发Id…

        </span>

      </el-form-item>

      <el-form-item v-if="isWorkflow" label="续跑">

        <el-switch v-model="form.continue" :disabled="enrollLocked" />

        <FieldHint :html="batch.jobEdit.continueHint" />

      </el-form-item>

      <el-form-item v-if="isWorkflow && !String(form.topicId || '').trim()" label="业务系统">

        <el-select v-model="form.systemIds" multiple filterable style="width: 100%">

          <el-option

            v-for="s in systems"

            :key="s.id || s.name"

            :label="(s.id || s.name) + (s.path ? ' · ' + s.path : '')"

            :value="s.id || s.name"

          />

        </el-select>

        <FieldHint html="可选。不填研发Id 时保存会自动开题并绑定本任务（题名=任务名称，任务说明与进度文件及任务包种子产物）；不选业务系统也会照常开题。" />

      </el-form-item>

      <el-form-item v-if="!isScript" label="融融监看">

        <el-switch v-model="form.supervisor.enabled" />

        <span style="margin-left: 8px; font-size: 12px">开=她盯；关=用问询提示词</span>

        <FieldHint :html="batch.jobEdit.supervisorHint" />

        <p style="margin: 6px 0 0; font-size: 12px">

          默认规则在

          <router-link to="/batch/supervisor">定时任务 → 融融监看</router-link>

        </p>

        <p
          v-if="form.supervisor.enabled"
          style="margin: 6px 0 0; font-size: 12px; color: var(--el-color-primary)"
        >
          已开启：问询提示词不生效（已隐藏），已填内容保留，关回后仍可用。
        </p>

      </el-form-item>

      <el-form-item v-if="!isScript && !form.supervisor.enabled" label="问询提示词">

        <CompletionAskBlock

          v-model:user-prompt="form.completionUserPrompt"

          :system-prompt="askMeta.systemPrompt"

          :default-user-prompt="askMeta.defaultUserPrompt"

          :global-user-prompt="askMeta.globalUserPrompt"

          job-override

        />

      </el-form-item>

      <template v-if="!isScript && form.supervisor.enabled">

        <el-form-item v-if="companionFunctions.length > 1" label="监看功能">

          <el-select v-model="form.supervisor.function" style="width: 100%">

            <el-option

              v-for="fid in companionFunctions"

              :key="fid"

              :label="fid"

              :value="fid"

            />

          </el-select>

        </el-form-item>

        <el-form-item label="必须完成（不转待用户）">

          <el-switch v-model="form.supervisor.forceComplete" />

          <FieldHint html="开启后融融判「待用户」时不再停下等人，自动按可逆默认继续，直到完成或轮次用尽；不可逆/授权类操作也会被自动代答，请确认可接受再开。" />

        </el-form-item>

      </template>

      <el-form-item label="成功后关闭任务">

        <el-switch v-model="form.closeJobOnSuccess" />

        <FieldHint :html="batch.jobEdit.closeJobOnSuccessHint" />

      </el-form-item>

      <el-form-item v-if="form.kind === 'prompt'" label="技能路径">

        <el-input

          v-model="form.skillPathsText"

          type="textarea"

          :rows="5"

          :placeholder="SKILL_PATH_EXAMPLE"

          style="font-family: ui-monospace, monospace; font-size: 12px"

        />

        <FieldHint :html="batch.jobEdit.skillPathsNoPack + '<br>' + batch.jobEdit.skillPathsHint" />

      </el-form-item>

      <el-form-item v-if="!isScript" label="提示词">

        <el-input v-model="form.prompt" type="textarea" :rows="5" />

        <FieldHint :html="batch.jobEdit.promptHint" />

      </el-form-item>



      <el-divider content-position="left">② 何时执行</el-divider>

      <el-form-item label="定时规则">

        <el-input v-model="form.schedule" />

        <CronHint :schedule="form.schedule" />

        <div style="display:flex;gap:8px;align-items:center;margin-top:4px;">
          <el-button size="small" @click="checkCron">校验并预览最近 3 次</el-button>
          <span v-if="cronPreview?.ok" style="font-size:12px;color:#67c23a">{{ cronPreview.runs.map(r => r.local).join(" · ") }}</span>
          <span v-else-if="cronPreview" style="font-size:12px;color:#f56c6c">{{ cronPreview.error }}</span>
        </div>

      </el-form-item>

      <el-form-item label="重试">

        <el-input-number v-model="form.maxRetries" :min="0" />

        <FieldHint html="失败后自动重试次数；0 表示不重试。" />

      </el-form-item>

      <el-form-item label="超时(ms)">

        <el-input v-model="form.timeoutMs" placeholder="null=不限" />

        <FieldHint :html="batch.jobEdit.timeoutHint" />

      </el-form-item>

      <el-form-item v-if="!isScript" label="会话">

        <el-select v-model="form.sessionMode">

          <el-option :label="batch.fields.sessionNew" value="new" />

          <el-option :label="batch.fields.sessionBind" value="bind" />

        </el-select>

        <FieldHint :html="batch.fields.session" />

      </el-form-item>

      <el-form-item v-if="!isScript && form.sessionMode === 'bind'" label="sessionId">

        <el-input v-model="form.sessionId" :placeholder="batch.fields.sessionIdPlaceholder" />

      </el-form-item>

      <el-form-item label="启用">

        <el-switch v-model="form.enabled" />

        <FieldHint :html="batch.jobEdit.enabledHint" />

      </el-form-item>

      <el-form-item>

        <el-divider content-position="left">③ 结果通知</el-divider>
      </el-form-item>
      <el-form-item label="成功后发通知">
        <el-switch v-model="form.successNotification.enabled" aria-label="成功后发送通知" />
        <FieldHint html="任务成功后向消息中心发送通知，默认关闭。" />
      </el-form-item>
      <template v-if="form.successNotification.enabled">
        <el-form-item label="消息标题" required>
          <el-input v-model="form.successNotification.title" aria-label="消息标题" maxlength="20" show-word-limit />
        </el-form-item>
        <el-form-item label="消息内容" required>
          <el-input v-model="form.successNotification.content" aria-label="消息内容" type="textarea" :rows="4" maxlength="100" show-word-limit />
        </el-form-item>
      </template>
      <el-form-item>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>

      </el-form-item>

    </el-form>

  </div>

</template>

<style scoped>
.job-edit-form {
  width: min(100%, 820px);
  padding: 4px 0 20px;
}
.job-edit-form :deep(.el-form-item) { margin-bottom: 18px; }
.job-edit-form :deep(.el-select),
.job-edit-form :deep(.el-autocomplete),
.job-edit-form :deep(.el-input-number) { max-width: 100%; }
@media (max-width: 640px) {
  .job-edit-form { width: 100%; }
  .job-edit-form :deep(.el-form-item) { display: block; }
  .job-edit-form :deep(.el-form-item__label) { display: block; width: auto !important; padding: 0 0 6px; line-height: 1.4; text-align: left; }
  .job-edit-form :deep(.el-form-item__content) { margin-left: 0 !important; }
}
</style>

