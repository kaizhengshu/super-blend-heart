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

import HelpTip from "../components/console/HelpTip.vue";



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

const pageHelpVisible = computed(() => !!fromTemplate.value || isWorkflow.value);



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
  acceptFormat:"",acceptCriteria:"",acceptManual:false,
  dependsOnPrevious: false,
  catchUp: "all",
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

    const data = await getTopics({ limit: 5, view: 'ordinary' });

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
    acceptFormat:job.acceptFormat||"",acceptCriteria:job.acceptCriteria||"",acceptManual:!!job.acceptManual,
    dependsOnPrevious: job.dependsOnPrevious === true,
    catchUp: job.catchUp || "skip",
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

  for(const key of ["acceptFormat","acceptManual","acceptCriteria"]){
    const value=key==="acceptCriteria"?form.value[key]?.trim():form.value[key]
    if(value)body[key]=value
    else delete body[key]
  }
  if (!form.value.runOnce) body.dependsOnPrevious = !!form.value.dependsOnPrevious;
  if (!form.value.runOnce) body.catchUp = form.value.catchUp || "skip";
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
    ElMessage.error("开启通知后，请填写通知标题和通知内容");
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

    let friendlyError = e.message;

    if (e.status === 422 && e.body?.error === "topic_already_enrolled") {

      const backendMessage = e.body.details?.[0]?.message || "";
      const conflictJobId = parseConflictJobId(backendMessage);
      const message = conflictJobId
        ? `该研发任务已被其他长期跟进任务占用（${conflictJobId}）。请编辑已有任务或先关闭它。`
        : "该研发任务已被其他长期跟进任务占用，请检查已有任务。";

      enrollConflict.value = {

        message,

        jobId: conflictJobId,

      };
      friendlyError = message;

    }

    const j12 = e.body?.details?.find((d) => d.code === "J12");

    if (j12) {
      topicError.value = batch.jobEdit.topicIdNotFound;
      friendlyError = batch.jobEdit.topicIdNotFound;
    }

    ElMessage.error(friendlyError);

  } finally {

    saving.value = false;

  }

}



onMounted(async () => {
  await load();
});

</script>



<template>
  <div class="job-edit-page">
    <el-button link type="primary" class="job-back" @click="router.push('/batch/jobs')">← 我的任务</el-button>

    <div class="job-edit-head">
      <div class="job-edit-head__main">
        <h2 class="job-edit-title">{{ isNew ? "新建定时任务" : "编辑任务" }}</h2>
        <HelpTip v-if="pageHelpVisible" :title="batch.jobEdit.title" label="任务">
          <p v-if="fromTemplate">{{ batch.jobEdit.fromTemplate }}</p>
          <p v-if="isWorkflow">{{ batch.jobEdit.workflowIntro }}</p>
        </HelpTip>
      </div>
      <p class="job-edit-sub">配置任务内容、执行时间与完成后的处理，保存后返回「我的任务」。</p>
    </div>

    <el-alert v-if="enrollLocked" type="info" :closable="false" class="job-alert">
      该任务由研发任务的「加入定时」创建：任务类型、关联研发任务与长期跟进已锁定，不可修改。
    </el-alert>

    <el-alert v-if="enrollConflict" type="error" :closable="false" class="job-alert">
      {{ enrollConflict.message }}
      <el-button
        v-if="enrollConflict.jobId"
        link
        type="primary"
        class="job-alert-action"
        @click="router.push(`/batch/jobs/${encodeURIComponent(enrollConflict.jobId)}/edit`)"
      >
        编辑已有任务 →
      </el-button>
    </el-alert>

    <el-form class="job-edit-form" label-position="top" @submit.prevent>
      <section class="job-section" aria-labelledby="job-sec-what">
        <div class="job-section-head">
          <span class="job-section-index" aria-hidden="true">1</span>
          <h3 id="job-sec-what">做什么</h3>
        </div>

        <div class="job-fields">
          <el-form-item v-if="!isNew">
            <template #label>
              <span class="job-label">任务 Id<HelpTip :html="batch.jobEdit.jobIdHint" label="任务 Id" /></span>
            </template>
            <el-input :model-value="form.id" disabled />
          </el-form-item>

          <el-form-item>
            <template #label><span class="job-label">任务名称</span></template>
            <el-input v-model="form.name" />
          </el-form-item>

          <el-form-item>
            <template #label>
              <span class="job-label">
                任务类型<HelpTip v-if="enrollLocked" :html="batch.jobEdit.kindLocked" label="任务类型" />
              </span>
            </template>
            <el-select v-model="form.kind" :disabled="enrollLocked" class="job-control">
              <el-option label="任务包（Pack）" value="workflow" />
              <el-option label="提示词" value="prompt" />
              <el-option label="脚本" value="script" />
            </el-select>
          </el-form-item>

          <el-form-item v-if="isWorkflow">
            <template #label>
              <span class="job-label">任务包<HelpTip :html="packHint" label="任务包" /></span>
            </template>
            <el-select v-model="form.packId" :disabled="packLocked" class="job-control">
              <el-option v-for="p in packs" :key="p.id" :label="p.label" :value="p.id" />
            </el-select>
          </el-form-item>

          <el-form-item v-if="form.kind === 'prompt'">
            <template #label>
              <span class="job-label">
                执行助手（Agent）<HelpTip
                  html="提示词任务使用的执行助手：内置 build / plan，其余来自融核的 .opencode/agents。"
                  label="执行助手"
                />
              </span>
            </template>
            <el-select v-model="form.agentId" filterable allow-create class="job-control">
              <el-option v-for="a in agents" :key="a.id" :label="a.label" :value="a.id" />
            </el-select>
          </el-form-item>

          <el-form-item v-if="isScript">
            <template #label>
              <span class="job-label">
                脚本路径<HelpTip
                  html="相对 blend-heart 根目录；由运行器直接执行该脚本，标准输出作为本次结果。"
                  label="脚本路径"
                />
              </span>
            </template>
            <el-input
              v-model="form.scriptPath"
              placeholder="tools/bh-platform-sim/scripts/xxx.mjs"
              class="job-mono"
            />
          </el-form-item>

          <el-form-item v-if="isWorkflow" :error="topicError">
            <template #label>
              <span class="job-label">
                研发任务<HelpTip
                  v-if="!topicError"
                  :html="enrollLocked ? batch.jobEdit.topicIdLocked : batch.jobEdit.topicIdHint"
                  label="研发任务"
                />
              </span>
            </template>
            <el-autocomplete
              v-model="form.topicId"
              :disabled="enrollLocked"
              :placeholder="batch.jobEdit.topicIdPlaceholder"
              :fetch-suggestions="queryTopicSuggestions"
              :trigger-on-focus="true"
              clearable
              class="job-control"
              value-key="value"
              @select="onTopicSelect"
              @blur="resolveTopicFromInput"
            >
              <template #default="{ item }">
                <span>{{ item.label || item.value }}</span>
              </template>
            </el-autocomplete>
            <span v-if="resolvingTopic" class="job-inline-status">正在校验研发任务…</span>
          </el-form-item>

          <el-form-item v-if="isWorkflow">
            <template #label>
              <span class="job-label">
                长期跟进研发任务<HelpTip :html="batch.jobEdit.continueHint" label="长期跟进研发任务" />
              </span>
            </template>
            <el-switch v-model="form.continue" :disabled="enrollLocked" />
          </el-form-item>

          <el-form-item v-if="isWorkflow && !String(form.topicId || '').trim()">
            <template #label>
              <span class="job-label">
                关联业务系统<HelpTip
                  html="可选：新建研发任务时一并写入的业务系统；不选也会照常新建研发任务。"
                  label="关联业务系统"
                />
              </span>
            </template>
            <el-select v-model="form.systemIds" multiple filterable class="job-control" placeholder="可选">
              <el-option
                v-for="s in systems"
                :key="s.id || s.name"
                :label="(s.id || s.name) + (s.path ? ' · ' + s.path : '')"
                :value="s.id || s.name"
              />
            </el-select>
          </el-form-item>

          <el-form-item v-if="form.kind === 'prompt'" class="job-field-full">
            <template #label>
              <span class="job-label">
                技能目录<HelpTip
                  :html="batch.jobEdit.skillPathsNoPack + '<br>' + batch.jobEdit.skillPathsHint"
                  label="技能目录"
                />
              </span>
            </template>
            <el-input
              v-model="form.skillPathsText"
              type="textarea"
              :rows="4"
              :placeholder="SKILL_PATH_EXAMPLE"
              class="job-mono"
            />
          </el-form-item>

          <el-form-item v-if="!isScript" class="job-field-full">
            <template #label>
              <span class="job-label">
                任务提示词<HelpTip :html="batch.jobEdit.promptHint" label="任务提示词" />
              </span>
            </template>
            <el-input v-model="form.prompt" type="textarea" :rows="4" />
          </el-form-item>
        </div>
      </section>

      <section class="job-section" aria-labelledby="job-sec-when">
        <div class="job-section-head">
          <span class="job-section-index" aria-hidden="true">2</span>
          <h3 id="job-sec-when">何时执行</h3>
        </div>

        <div class="job-fields">
          <el-form-item class="job-field-full">
            <template #label><span class="job-label">定时规则</span></template>
            <el-input v-model="form.schedule" class="job-mono" />
            <CronHint :schedule="form.schedule" collapse />
            <div class="job-cron-actions">
              <el-button size="small" @click="checkCron">校验并预览最近 3 次</el-button>
              <span v-if="cronPreview?.ok" class="job-cron-result job-cron-result--ok">
                {{ cronPreview.runs.map((r) => r.local).join(" · ") }}
              </span>
              <span v-else-if="cronPreview" class="job-cron-result job-cron-result--err">
                {{ cronPreview.error }}
              </span>
            </div>
          </el-form-item>

          <el-form-item>
            <template #label>
              <span class="job-label">
                失败重试次数<HelpTip html="失败后自动重试的次数；0 表示不重试。" label="失败重试次数" />
              </span>
            </template>
            <el-input-number v-model="form.maxRetries" :min="0" />
          </el-form-item>

          <el-form-item>
            <template #label>
              <span class="job-label">
                超时（毫秒）<HelpTip :html="batch.jobEdit.timeoutHint" label="超时" />
              </span>
            </template>
            <el-input v-model="form.timeoutMs" placeholder="留空 = 不单独限时" class="job-mono" />
          </el-form-item>

          <el-form-item v-if="!isScript">
            <template #label>
              <span class="job-label">会话方式<HelpTip :html="batch.fields.session" label="会话方式" /></span>
            </template>
            <el-select v-model="form.sessionMode" class="job-control">
              <el-option :label="batch.fields.sessionNew" value="new" />
              <el-option :label="batch.fields.sessionBind" value="bind" />
            </el-select>
          </el-form-item>

          <el-form-item v-if="!isScript && form.sessionMode === 'bind'">
            <template #label><span class="job-label">会话 Id</span></template>
            <el-input v-model="form.sessionId" :placeholder="batch.fields.sessionIdPlaceholder" class="job-mono" />
          </el-form-item>

          <el-form-item>
            <template #label>
              <span class="job-label">
                启用定时调度<HelpTip :html="batch.jobEdit.enabledHint" label="启用定时调度" />
              </span>
            </template>
            <el-switch v-model="form.enabled" />
          </el-form-item>
        </div>
      </section>

      <section class="job-section" aria-labelledby="job-sec-after">
        <div class="job-section-head">
          <span class="job-section-index" aria-hidden="true">3</span>
          <h3 id="job-sec-after">完成后</h3>
        </div>

        <div class="job-fields">
          <el-form-item v-if="!isScript">
            <template #label>
              <span class="job-label">
                融融监看
                <HelpTip label="融融监看">
                  <p v-html="batch.jobEdit.supervisorHint" />
                  <p><router-link to="/batch/supervisor">打开「融融监看」查看默认规则</router-link></p>
                  <p v-if="form.supervisor.enabled">
                    融融监看已开启：完成确认提示词不生效并已隐藏，已填内容不会丢失，关闭监看后可继续使用。
                  </p>
                </HelpTip>
              </span>
            </template>
            <el-switch v-model="form.supervisor.enabled" />
          </el-form-item>

          <el-form-item label="业务验收" class="job-field-full">
            <div style="display:grid;gap:8px;width:100%">
              <el-select v-model="form.acceptFormat" clearable placeholder="程序检查（可选）">
                <el-option label="有效 JSON" value="json" />
                <el-option label="JSON 差异清单为空（differences）" value="noDifferences" />
                <el-option label="Markdown 标题与清单" value="markdown" />
              </el-select>
              <el-input v-model="form.acceptCriteria" maxlength="2000" placeholder="独立 AI 复核标准（留空跳过）" />
              <el-checkbox v-model="form.acceptManual">最后由我确认，验收通过后交付</el-checkbox>
            </div>
          </el-form-item>
          <el-form-item v-if="!form.runOnce" label="跨期依赖">
            <el-checkbox v-model="form.dependsOnPrevious">上期处理结束后再启动下一期</el-checkbox>
          </el-form-item>
          <el-form-item v-if="!form.runOnce" label="冲突后补跑">
            <el-radio-group v-model="form.catchUp">
              <el-radio-button value="all">逐次补跑</el-radio-button>
              <el-radio-button value="latest">只补最近一次</el-radio-button>
              <el-radio-button value="skip">跳过</el-radio-button>
            </el-radio-group>
          </el-form-item>
          <el-form-item v-if="!isScript">
            <template #label>
              <span class="job-label">
                成功后一律关闭任务<HelpTip :html="batch.jobEdit.closeJobOnSuccessHint" label="成功后一律关闭任务" />
              </span>
            </template>
            <el-switch v-model="form.closeJobOnSuccess" />
          </el-form-item>

          <el-form-item v-if="!isScript && !form.supervisor.enabled" class="job-field-full">
            <template #label>
              <span class="job-label">
                完成确认提示词<HelpTip :html="batch.jobEdit.completionAskHint" label="完成确认提示词" />
              </span>
            </template>
            <CompletionAskBlock
              v-model:user-prompt="form.completionUserPrompt"
              :system-prompt="askMeta.systemPrompt"
              :default-user-prompt="askMeta.defaultUserPrompt"
              :global-user-prompt="askMeta.globalUserPrompt"
              job-override
            />
          </el-form-item>

          <template v-if="!isScript && form.supervisor.enabled">
            <el-form-item v-if="companionFunctions.length > 1">
              <template #label><span class="job-label">监看功能</span></template>
              <el-select v-model="form.supervisor.function" class="job-control">
                <el-option v-for="fid in companionFunctions" :key="fid" :label="fid" :value="fid" />
              </el-select>
            </el-form-item>

            <el-form-item>
              <template #label>
                <span class="job-label">
                  必须完成（不转人工）<HelpTip
                    html="开启后，即使融融拿不准也自动按可逆默认继续执行，不暂停等你确认，直到完成或轮次用尽；涉及不可逆或授权的操作也会被自动代答，请确认可接受后再开。"
                    label="必须完成"
                  />
                </span>
              </template>
              <el-switch v-model="form.supervisor.forceComplete" />
            </el-form-item>
          </template>

          <div class="job-subhead job-field-full">成功通知</div>

          <el-form-item>
            <template #label>
              <span class="job-label">
                成功后发送通知<HelpTip
                  html="任务成功后向「通知与待办」发送一条通知；默认关闭。"
                  label="成功后发送通知"
                />
              </span>
            </template>
            <el-switch v-model="form.successNotification.enabled" aria-label="成功后发送通知" />
          </el-form-item>

          <template v-if="form.successNotification.enabled">
            <el-form-item required>
              <template #label><span class="job-label">通知标题</span></template>
              <el-input
                v-model="form.successNotification.title"
                aria-label="通知标题"
                maxlength="20"
                show-word-limit
              />
            </el-form-item>

            <el-form-item required class="job-field-full">
              <template #label><span class="job-label">通知内容</span></template>
              <el-input
                v-model="form.successNotification.content"
                aria-label="通知内容"
                type="textarea"
                :rows="3"
                maxlength="100"
                show-word-limit
              />
            </el-form-item>
          </template>
        </div>
      </section>

      <div class="job-actions">
        <el-button @click="router.push('/batch/jobs')">取消</el-button>
        <el-button type="primary" :loading="saving" @click="save">保存</el-button>
      </div>
    </el-form>
  </div>
</template>

<style scoped>
.job-edit-page {
  width: 100%;
  max-width: none;
}

.job-back {
  margin-bottom: 6px;
}

.job-edit-head {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 14px;
}

.job-edit-head__main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px 6px;
}

.job-edit-title {
  margin: 0;
  font-size: 20px;
  font-weight: 650;
  line-height: 1.25;
  letter-spacing: -0.03em;
  color: var(--bh-ink);
}

.job-edit-sub {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--el-text-color-secondary);
}

.job-alert {
  margin-bottom: 12px;
}

.job-alert-action {
  margin-left: 8px;
}

.job-edit-form {
  width: 100%;
  padding: 0 0 8px;
}

.job-section {
  margin-bottom: 12px;
  padding: 15px 18px 1px;
  border: 1px solid var(--bh-line);
  border-radius: var(--bh-radius);
  background: var(--bh-surface);
  box-shadow: var(--bh-shadow-soft);
}

.job-section-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.job-section-head h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 650;
  letter-spacing: 0.01em;
  color: var(--bh-ink);
}

.job-section-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: var(--bh-cyan-soft);
  color: var(--bh-cyan-deep);
  font-size: 11.5px;
  font-weight: 700;
  line-height: 1;
}

.job-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;
}

.job-edit-form :deep(.job-field-full) {
  grid-column: 1 / -1;
}

.job-edit-form :deep(.el-form-item) {
  margin-bottom: 14px;
}

.job-edit-form :deep(.el-form-item__label) {
  display: flex;
  align-items: center;
  width: 100%;
  height: auto;
  margin-bottom: 4px;
  padding: 0;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--bh-ink-soft);
}

.job-edit-form :deep(.el-form-item__content) {
  min-width: 0;
}

.job-label {
  display: inline-flex;
  align-items: center;
  min-width: 0;
}

.job-control {
  width: 100%;
}

.job-edit-form :deep(.el-select),
.job-edit-form :deep(.el-autocomplete),
.job-edit-form :deep(.el-input),
.job-edit-form :deep(.el-textarea) {
  max-width: 100%;
}

.job-edit-form :deep(.el-select),
.job-edit-form :deep(.el-autocomplete) {
  width: 100%;
}

.job-edit-form :deep(.el-input-number) {
  width: 150px;
  max-width: 100%;
}

.job-edit-form :deep(.job-mono .el-input__inner),
.job-edit-form :deep(.job-mono .el-textarea__inner) {
  font-family: var(--bh-font-mono);
  font-size: 12px;
}

.job-edit-form :deep(.el-textarea__inner) {
  resize: vertical;
}

.job-inline-status {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.job-subhead {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 2px 0 10px;
  padding-top: 10px;
  border-top: 1px dashed var(--bh-line);
  font-size: 11.5px;
  font-weight: 650;
  letter-spacing: 0.08em;
  color: var(--el-text-color-secondary);
}

.job-subhead::after {
  content: "";
  flex: 1;
  height: 1px;
  background: var(--bh-line);
}

.job-cron-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  margin-top: 4px;
}

.job-cron-result {
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.job-cron-result--ok {
  color: var(--el-color-success);
}

.job-cron-result--err {
  color: var(--el-color-danger);
}

.job-edit-form :deep(.ask-label) {
  margin: 8px 0 4px;
  font-size: 12px;
}

.job-edit-form :deep(.ask-label:first-child) {
  margin-top: 0;
}

.job-edit-form :deep(.ask-sys),
.job-edit-form :deep(.ask-preview) {
  max-height: 160px;
  padding: 8px 10px;
  font-size: 11.5px;
}

.job-actions {
  position: sticky;
  bottom: 12px;
  z-index: 5;
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 2px;
  padding: 8px 78px 8px 12px;
  border: 1px solid var(--bh-line);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.92);
  backdrop-filter: blur(8px);
  box-shadow: 0 8px 24px rgba(28, 36, 52, 0.08);
}

.job-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

@media (max-width: 768px) {
  .job-edit-page {
    width: 100%;
  }

  .job-edit-title {
    font-size: 19px;
  }

  .job-section {
    padding: 13px 13px 0;
    border-radius: 14px;
  }

  .job-fields {
    grid-template-columns: minmax(0, 1fr);
    gap: 0;
  }

  .job-edit-form :deep(.el-form-item) {
    margin-bottom: 12px;
  }

  .job-actions {
    bottom: 8px;
    padding: 8px 78px 8px 10px;
  }

  .job-actions :deep(.el-button) {
    flex: 1;
  }
}

</style>
