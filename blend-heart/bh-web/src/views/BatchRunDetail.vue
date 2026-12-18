<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { CopyDocument } from "@element-plus/icons-vue";
import {
  agentMessagesStreamUrl,
  cancelRun,
  decideBatch,
  getJob,
  getRun,
  getAgentReport,
  runLogStreamUrl,
} from "../api";
import { batch } from "../copy/consoleHelp.js";
import { isOpencodeRunError, isStubRunOutput } from "../composables/useBatchRunnerStatus.js";
import { formatBeijingTime, rewriteIsoToBeijing } from "../utils/beijingTime.js";
import { runStatusLabel } from "../composables/useBatchTopic.js";
import ConversationTranscript from "../components/ConversationTranscript.vue";
import { archivedDialogue, mergeScheduledRows, scheduledMessages } from "../components/scheduledConversation.js";

const route = useRoute();
const router = useRouter();
const loading = ref(true);
const run = ref(null);
const deciding=ref(false)
async function decide(action){
  if(deciding.value)return
  deciding.value=true
  try{await decideBatch(runId.value,run.value.acceptance.token,action)}
  catch(e){ElMessage.error(e.message)}
  finally{deciding.value=false;await load(false)}
}
const notFound = ref(false);
const jobName = ref("");
const jobKind = ref("");
const jobContinue = ref(false);
const jobTopicId = ref("");
const logTail = ref("");
const deliveryContent = ref("");
const agentReport = ref("");
const agentDialogue = ref("");
const dialogueArchive = computed(() => archivedDialogue(agentDialogue.value));
const cancelling = ref(false);
const sseConnected = ref(false);
const logEl = ref(null);
const followLog = ref(true);
const liveDialogVisible = ref(false);
const liveRows = ref([]);
const liveError = ref("");
const liveConnected = ref(false);
const liveTranscript = ref(null);
const liveLoading = ref(false);
const liveEnded = ref(false);
const liveMessages = computed(() => scheduledMessages(liveRows.value));
const scheduledRoles = { user: batch.runDetail.liveRoleUser, agent: batch.runDetail.liveRoleAgent };
let followConversation = true;

/** @type {EventSource | null} */
let eventSource = null;
/** @type {EventSource | null} */
let liveEventSource = null;
/** @type {ReturnType<typeof setInterval> | null} */
let pollTimer = null;
/** @type {Set<string>} */

const runId = computed(() => route.params.id);

async function copyRunId() {
  const value = String(run.value?.id || runId.value || "");
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
    ElMessage.success("执行编号已复制");
  } catch {
    ElMessage.error("复制失败，请检查浏览器剪贴板权限");
  }
}

const canCancel = computed(() =>
  ["running", "pending_supervisor", "needs_user"].includes(run.value?.status),
);

const isFailed = computed(() => {
  const s = run.value?.status;
  return s && !["success", "running", "pending_supervisor", "needs_user", "workflow_owned"].includes(s);
});

const isRunning = computed(() =>
  ["running", "pending_supervisor", "needs_user"].includes(run.value?.status),
);

const jobEditPath = computed(() => {
  const flow = run.value?.workflow
  if (flow?.missionId && flow.nodeId) return { path: '/flows/instances/' + encodeURIComponent(flow.missionId), query: { node: flow.nodeId } }
  const id = run.value?.jobId;
  return id ? `/batch/jobs/${encodeURIComponent(id)}/edit` : "";
});

const hasDelivery = computed(
  () => !!run.value?.deliveryPath || !!deliveryContent.value?.trim(),
);

const isStubRun = computed(() =>
  isStubRunOutput(run.value?.outputText) || isStubRunOutput(logTail.value),
);

const isOpencodeFailure = computed(() =>
  isOpencodeRunError(run.value?.error) ||
  isOpencodeRunError(logTail.value) ||
  isOpencodeRunError(run.value?.outputText),
);

const failHint = computed(() => {
  if (jobKind.value === "workflow" && (jobContinue.value || jobTopicId.value)) {
    return batch.runDetail.failWorkflowContinue;
  }
  return batch.runDetail.failGeneric;
});

function triggerLabel(v) {
  if (v === "workflow") return "流程编排";
  if (v === "cron") return batch.runDetail.triggerCron;
  if (v === "manual") return batch.runDetail.triggerManual;
  return v || "—";
}

function statusLabel(v) {
  return runStatusLabel(v, batch);
}

function onLogScroll() {
  const el = logEl.value;
  if (!el) return;
  followLog.value = el.scrollHeight - el.scrollTop - el.clientHeight < 32;
}

function scrollLogToEnd() {
  nextTick(() => {
    const el = logEl.value;
    if (!el || !followLog.value) return;
    el.scrollTop = el.scrollHeight;
  });
}

watch(logTail, scrollLogToEnd);

function closeStream() {
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  sseConnected.value = false;
}

function startSse() {
  closeStream();
  if (run.value?.status !== "running") return;
  // 历史已由 run detail 的 logTail 加载；SSE 只推增量（按字节偏移），避免整文件重放导致重复
  const skipBytes = logTail.value
    ? new TextEncoder().encode(logTail.value).length
    : 0;
  const url = runLogStreamUrl(runId.value, skipBytes);
  eventSource = new EventSource(url);
  eventSource.onopen = () => {
    sseConnected.value = true;
  };
  eventSource.onmessage = (ev) => {
    try {
      const data = JSON.parse(ev.data);
      if (data.chunk) logTail.value += data.chunk;
    } catch {
      /* ignore */
    }
  };
  eventSource.addEventListener("end", async (ev) => {
    closeStream();
    try {
      const data = JSON.parse(/** @type {MessageEvent} */ (ev).data);
      if (data.status) await load(false);
    } catch {
      await load(false);
    }
  });
  eventSource.onerror = () => {
    closeStream();
    startPoll();
  };
}

function startPoll() {
  if (pollTimer) return;
  pollTimer = setInterval(() => {
    if (isRunning.value) load(false);
  }, 5000);
}

function followLiveScroll() {
  const box = liveTranscript.value?.getViewport();
  if (box) followConversation = box.scrollHeight - box.scrollTop - box.clientHeight < 48;
}

function appendLiveRows(rows) {
  const updated = mergeScheduledRows(liveRows.value, rows);
  if (updated === liveRows.value) return;
  liveRows.value = updated;
  nextTick(() => {
    const box = liveTranscript.value?.getViewport();
    if (box && followConversation) box.scrollTop = box.scrollHeight;
  });
}

function closeLive() {
  if (liveEventSource) {
    liveEventSource.close();
    liveEventSource = null;
  }
  liveConnected.value = false;
  liveLoading.value = false;
}

function streamError(code) {
  if (code === "no_session") return batch.runDetail.liveNoSession;
  if (code === "opencode_unreachable") return "无法连接 OpenCode，会话暂不可读取。";
  if (code === "run_not_found") return "找不到对应执行记录，会话读取已结束。";
  return typeof code === "string" ? code : "";
}

function openLive() {
  closeLive();
  liveRows.value = [];
  liveError.value = "";
  liveEnded.value = false;
  followConversation = true;
  if (!run.value?.sessionId) {
    liveError.value = batch.runDetail.liveNoSession;
    return;
  }
  liveLoading.value = true;
  const source = new EventSource(agentMessagesStreamUrl(runId.value));
  liveEventSource = source;
  source.onopen = () => {
    if (source !== liveEventSource) return;
    liveConnected.value = true;
    liveLoading.value = false;
  };
  source.onmessage = (ev) => {
    if (source !== liveEventSource) return;
    try {
      const data = JSON.parse(ev.data);
      if (data.rows) appendLiveRows(data.rows);
      if (data.error) liveError.value = streamError(data.error);
    } catch {
      /* Ignore malformed transit data without corrupting the rendered record. */
    }
  };
  source.addEventListener("end", (ev) => {
    if (source !== liveEventSource) return;
    try {
      const data = JSON.parse(ev.data);
      if (data.error) liveError.value = streamError(data.error);
    } catch {
      /* Older servers may not attach an end reason. */
    }
    closeLive();
    liveEnded.value = !liveError.value;
  });
  source.onerror = () => {
    if (source !== liveEventSource) return;
    if (!liveError.value) liveError.value = liveRows.value.length ?
      "会话连接已断开，已保留已收到的内容。" : batch.runDetail.liveStreamUnavailable;
    closeLive();
  };
}

/**
 * @param {string} next
 * @param {import('vue').Ref<string>} target
 */
function assignIfChanged(target, next) {
  const v = String(next || "");
  if (target.value !== v) target.value = v;
}

async function load(showSpinner = true) {
  if (showSpinner) loading.value = true;
  try {
    let res;
    try {
      res = await getRun(runId.value);
    } catch (e) {
      if (e?.status === 404) {
        notFound.value = true;
        return;
      }
      throw e;
    }
    notFound.value = !res?.run;
    const prevStatus = run.value?.status;
    const prevJobId = run.value?.jobId;
    run.value = res.run;
    // 轮询时不要先清空再填：会闪空、整页高度抖
    if (run.value?.workflow?.missionId) {
      jobName.value = run.value.jobName || run.value.workflow.nodeId
      jobKind.value = run.value.kind || ''
      jobTopicId.value = run.value.topicId || ''
      jobContinue.value = false
    } else if (run.value?.jobId && (showSpinner || run.value.jobId !== prevJobId || !jobName.value)) {
      try {
        const j = await getJob(run.value.jobId);
        jobName.value = j?.name || "";
        jobKind.value = j?.kind || "";
        jobContinue.value = j?.continue === true;
        jobTopicId.value = j?.topicId ? String(j.topicId) : "";
      } catch {
        if (showSpinner) jobName.value = "";
      }
    }
    const live =
      sseConnected.value &&
      ["running", "pending_supervisor", "needs_user"].includes(prevStatus || "");
    if (!live) assignIfChanged(logTail, res.logTail || "");
    assignIfChanged(deliveryContent, res.deliveryContent || "");
    try {
      const ag = await getAgentReport(runId.value);
      assignIfChanged(agentReport, ag.report?.markdown || "");
      assignIfChanged(agentDialogue, ag.dialogue?.markdown || "");
    } catch {
      /* 无报告 */
    }
    if (run.value?.status === "running" && !eventSource) {
      startSse();
    }
    if (!["running", "pending_supervisor", "needs_user"].includes(run.value?.status)) {
      closeStream();
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }
  } finally {
    if (showSpinner) loading.value = false;
  }
}

async function doCancel() {
  cancelling.value = true;
  try {
    await cancelRun(runId.value);
    ElMessage.success("已请求取消");
    await load();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    cancelling.value = false;
  }
}

onMounted(() => {
  load();
  startPoll();
});

onUnmounted(() => {
  closeStream();
  closeLive();
  if (pollTimer) clearInterval(pollTimer);
});
</script>

<template>
  <div v-loading="loading">
    <div class="rd-top">
      <el-button link type="primary" @click="router.push('/batch/runs')">← 执行历史</el-button>
      <div>
        <el-button v-if="run?.sessionId" type="primary" plain @click="liveDialogVisible = true">
          {{ isRunning ? batch.runDetail.liveReplies : "查看 OpenCode 会话" }}
        </el-button>
        <el-button v-if="jobEditPath" type="primary" @click="router.push(jobEditPath)">
          {{ run?.workflow?.missionId ? '查看编排节点' : batch.runDetail.jobDetail }}
        </el-button>
      </div>
    </div>
    <h2 style="margin:12px 0">{{ batch.runDetail.title }}</h2>
    <el-alert v-if="notFound" type="warning" :closable="false" show-icon style="margin-bottom: 12px">
      未找到该执行记录，可能已被删除。
    </el-alert>
    <el-alert v-if="isStubRun" type="info" :closable="false" show-icon style="margin-bottom: 12px">
      {{ batch.runDetail.stubRun }}
    </el-alert>
    <el-alert v-if="isOpencodeFailure" type="error" :closable="false" show-icon style="margin-bottom: 12px">
      {{ batch.runDetail.opencodeError }}
      <span v-if="run?.error" style="display:block;margin-top:6px;font-size:12px">{{ run.error }}</span>
    </el-alert>
    <el-alert v-if="isFailed && !isOpencodeFailure" type="warning" :closable="false" show-icon style="margin-bottom: 12px">
      {{ failHint }}
      <span v-if="run?.error && jobKind !== 'workflow'" style="display:block;margin-top:6px;font-size:12px">{{ run.error }}</span>
    </el-alert>
    <el-alert v-else-if="run?.status === 'pending_supervisor'" type="warning" :closable="false" show-icon style="margin-bottom: 12px">
      {{ batch.runDetail.pendingSupervisor }}
    </el-alert>
    <el-alert v-else-if="run?.status === 'needs_user'" type="warning" :closable="false" show-icon style="margin-bottom: 12px">
      {{ run.acceptance?.reason || batch.runDetail.needsUser }}
    </el-alert>
    <el-alert v-else-if="run?.status === 'workflow_owned'" type="warning" :closable="false" show-icon style="margin-bottom: 12px">
      {{ run.message || '本次普通定时没有派工。请在研发任务中核对流程归属，再处理旧计划。' }}
      <RouterLink v-if="run.topicId" :to="'/pack/topics/' + encodeURIComponent(run.topicId)">查看研发任务</RouterLink>
    </el-alert>
    <el-alert v-else-if="isRunning" type="info" :closable="false" show-icon style="margin-bottom: 12px">
      {{ batch.runDetail.running }}
    </el-alert>
    <el-card v-if="run?.acceptance" shadow="never" style="margin-bottom:12px">
      <strong>执行成功 · {{run.status==='cancelled'?'已取消验收':run.acceptance.reason}}</strong>
      <p v-if="run.acceptance.criteria">复核标准 · {{run.acceptance.criteria}}</p>
      <details v-if="run.outputText" :open="run.status==='needs_user'">
        <summary>本次交付正文</summary>
        <pre class="rd-block">{{run.outputText}}</pre>
      </details>
      <p v-for="(check,i) in run.acceptance.checks" :key="i">{{({program:'程序检查',ai:'独立 AI',manual:'人工确认'})[check.stage]}} · {{check.reason}}</p>
      <el-button v-if="run.publication?.ready && run.notificationError" :loading="deciding" @click="decide('notify')">仅重发成功通知</el-button>
      <el-button v-if="run.status==='supervisor_rejected' && run.acceptance.checks.at(-1)?.stage==='program'" :loading="deciding" @click="decide('inspect')">重查原件</el-button>
      <template v-if="run.status==='needs_user'">
        <el-button v-if="run.acceptance.status==='unknown'" :loading="deciding" @click="decide('recheck')">重新验收</el-button>
        <template v-if="run.acceptance.status==='manual'">
          <el-button type="primary" :disabled="deciding" @click="decide('approve')">确认交付</el-button>
          <el-button :disabled="deciding" @click="decide('reject')">驳回</el-button>
        </template>
      </template>
    </el-card>
    <el-alert
      v-if="run && !isRunning && !hasDelivery && run.status !== 'workflow_owned'"
      type="warning"
      :closable="false"
      show-icon
      style="margin-bottom: 12px"
    >
      {{ batch.runDetail.noReport }}
    </el-alert>

    <el-descriptions v-if="run" :column="2" border>
      <el-descriptions-item :label="batch.runDetail.labelRunId">
        <span>{{ run.id }}</span>
        <el-button
          link
          type="primary"
          :icon="CopyDocument"
          title="复制执行编号"
          aria-label="复制执行编号"
          style="margin-left: 4px"
          @click="copyRunId"
        />
      </el-descriptions-item>
      <el-descriptions-item :label="batch.runDetail.labelJobName">
        <span>{{ jobName || run.jobId || "—" }}</span>
      </el-descriptions-item>
      <el-descriptions-item :label="batch.runDetail.labelStatus">{{ statusLabel(run.status) }}</el-descriptions-item>
      <el-descriptions-item v-if="run.occurrence" label="原计划时间">
        {{ formatBeijingTime(run.occurrence.at) }}
        <span v-if="run.occurrence.reason"> · 冲突后补跑</span>
        <span v-if="run.occurrence.replaced?.length"> · 已合并 {{run.occurrence.replaced.length}} 期</span>
      </el-descriptions-item>
      <el-descriptions-item :label="batch.runDetail.labelTrigger">{{ triggerLabel(run.trigger) }}</el-descriptions-item>
      <el-descriptions-item :label="batch.runDetail.labelStarted">{{ formatBeijingTime(run.startedAt) || "—" }}</el-descriptions-item>
      <el-descriptions-item :label="batch.runDetail.labelFinished">{{ formatBeijingTime(run.finishedAt) || "—" }}</el-descriptions-item>
    </el-descriptions>

    <el-alert v-if="run.publication?.reason === 'delivery'" type="warning" :closable="false"
      title="执行成功，交付未完成" :description="run.deliveryError || '请核对交付位置，避免重复执行原任务。'" />
    <el-alert v-else-if="run.publication?.reason === 'supervisor'" type="info" :closable="false"
      title="执行已结束，等待监看核实" />
    <div v-if="run.workflow?.missionId" style="margin-top:12px">
      <el-button plain type="primary" @click="router.push({ path: '/flows/instances/' + encodeURIComponent(run.workflow.missionId), query: { node: run.workflow.nodeId } })">到所属流程查看与处理</el-button>
    </div>
    <div v-else-if="canCancel" style="margin-top:12px">
      <el-button type="danger" :loading="cancelling" @click="doCancel">{{ batch.runDetail.cancelRun }}</el-button>
      <el-tag v-if="sseConnected" size="small" type="success" style="margin-left:8px">{{ batch.runDetail.liveLog }}</el-tag>
    </div>

    <h3 class="rd-h">{{ batch.runDetail.labelLog }}</h3>
    <pre ref="logEl" class="rd-log" @scroll="onLogScroll">{{ rewriteIsoToBeijing(logTail) || batch.runDetail.empty }}</pre>

    <h3 class="rd-h">{{ batch.runDetail.labelReport }}</h3>
    <div v-if="run?.executionResult" class="rd-block">
      <strong>{{ run.executionResult.summary }}</strong>
      <p v-if="run.executionResult.blockedReason">未完成项 · {{run.executionResult.blockedReason}}</p>
      <p v-if="run.executionResult.openQuestion">待答复 · {{run.executionResult.openQuestion}}</p>
      <p v-for="name in run.executionResult.artifacts" :key="name">{{ name }}</p>
      <small v-if="run.workflow">模型回执 · 最终验收状态见编排节点</small>
    </div>
    <pre v-if="agentReport.trim()" class="rd-block">{{ rewriteIsoToBeijing(agentReport) }}</pre>
    <p v-else-if="!run?.executionResult" class="rd-empty">{{ batch.runDetail.empty }}</p>

    <h3 class="rd-h">验收对话存档</h3>
    <template v-if="dialogueArchive.raw.trim()">
      <p class="rd-path">只读 · 督办和验收的历史记录，可能仅保存摘录，不等同于完整 OpenCode 会话。</p>
      <ConversationTranscript
        class="archived-conversation" :messages="dialogueArchive.messages"
        empty-text="此存档格式无法可靠拆成消息，请查看原文。" readonly framed
      />
      <details class="raw-dialogue" :open="!dialogueArchive.messages.length">
        <summary>查看原始存档</summary>
        <pre class="rd-block" tabindex="0" aria-label="原始对话存档">{{ dialogueArchive.raw }}</pre>
      </details>
    </template>
    <p v-else class="rd-empty">{{ batch.runDetail.empty }}</p>

    <h3 class="rd-h">{{ batch.runDetail.labelDelivery }}</h3>
    <p v-if="run?.deliveryPath" class="rd-path">{{ batch.runDetail.deliveryHint }} · {{ run.deliveryPath }}</p>
    <pre v-if="hasDelivery" class="rd-block">{{ rewriteIsoToBeijing(deliveryContent) }}</pre>
    <p v-else class="rd-empty">{{ batch.runDetail.empty }}</p>
    <!-- 路由 Transition 要求单个元素根节点，弹窗须保留在页面根容器内。 -->
    <el-dialog
      v-model="liveDialogVisible"
      :title="isRunning ? batch.runDetail.liveReplies : 'OpenCode 会话记录'"
      width="min(760px, 94vw)"
      destroy-on-close
      @open="openLive"
      @close="closeLive"
    >
      <div class="live-hint">
        <small>只读</small>
        <el-tag v-if="liveConnected" size="small" type="success">{{ batch.runDetail.liveConnected }}</el-tag>
        <el-tag v-else-if="liveEnded" size="small" type="info">本次读取已结束</el-tag>
      </div>
      <ConversationTranscript ref="liveTranscript" class="live-conversation"
        :messages="liveMessages" :role-labels="scheduledRoles" :readonly="!liveConnected||!isRunning"
        :status="liveConnected&&isRunning?'running':undefined" :loading="liveLoading"
        :error-text="liveError" :empty-text="isRunning ? batch.runDetail.liveEmpty : '这次会话暂无可显示的消息。'"
        loading-text="正在读取 OpenCode 会话…" framed @scroll="followLiveScroll"
      />
    </el-dialog>
  </div>
</template>

<style scoped>
.rd-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.rd-h {
  margin: 20px 0 8px;
  font-size: 15px;
  font-weight: 650;
}
.rd-log,
.rd-block {
  margin: 0;
  padding: 10px 12px;
  overflow: auto;
  border-radius: 10px;
  border: 1px solid var(--bh-line, #e5e7eb);
  background: #161b27;
  color: #e8eef6;
  font-family: var(--bh-font-mono, ui-monospace, Menlo, Consolas, monospace);
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
}
.rd-log {
  height: min(42vh, 360px);
}
.rd-block {
  max-height: 240px;
}
.rd-empty {
  margin: 0;
  font-size: 13px;
  color: var(--bh-ink-soft, #64748b);
}
.rd-path {
  margin: 0 0 8px;
  font-size: 12px;
  color: var(--bh-ink-soft, #64748b);
}
.live-hint {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 6px 9px;
  margin-bottom: 10px;
  font-size: 12px;
  color: var(--bh-ink-soft, #6b7280);
}
.live-conversation { height: min(56dvh, 420px); }
.archived-conversation { max-height: min(55dvh, 330px); }
.raw-dialogue { margin-top: 8px; font-size: 13px; }
.raw-dialogue summary { margin-bottom: 6px; width: fit-content; cursor: pointer; }
.raw-dialogue .rd-block { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
