<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  clearReadNotifications,
  deleteNotification,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
  notificationAction,
} from "../api.js";
import {
  executionStateLabel,
  notificationContent,
  notificationKindLabel,
  notificationTitle,
  workTypeLabel,
} from "../copy/notificationLabels.js";

const rows = ref([]);
const expandedPrompts = ref(new Set());
const detailDialog = ref({ show: false, row: null });
function isLongPrompt(row) { return String(row.metadata?.prompt || row.content || "").length > 180; }
function promptText(row) { return String(row.metadata?.prompt || row.content || ""); }
function togglePrompt(id) { const next = new Set(expandedPrompts.value); next.has(id) ? next.delete(id) : next.add(id); expandedPrompts.value = next; }
function openMessage(row) { detailDialog.value = { show: true, row }; }
function detailText(row) { return row?.messageKind === "executable-prompt" ? promptText(row) : notificationContent(row); }
const statusFilter = ref("all");
const kindFilter = ref("all");
const loading = ref(false);
const route = useRoute();
const router = useRouter();
const unreadCount = computed(() => rows.value.filter((row) => !row.readAt).length);

function syncFiltersFromRoute() {
  statusFilter.value = ["all", "unread", "read"].includes(String(route.query.status || ""))
    ? String(route.query.status)
    : "all";
  kindFilter.value = ["all", "notification", "executable-prompt"].includes(String(route.query.messageKind || ""))
    ? String(route.query.messageKind)
    : "all";
}

function applyFilters() {
  const query = { ...route.query };
  if (statusFilter.value === "all") delete query.status;
  else query.status = statusFilter.value;
  if (kindFilter.value === "all") delete query.messageKind;
  else query.messageKind = kindFilter.value;
  router.replace({ path: "/notifications", query });
}

async function load() {
  loading.value = true;
  try {
    const params = {
      status: statusFilter.value === "all" ? undefined : statusFilter.value,
      messageKind: kindFilter.value === "all" ? undefined : kindFilter.value,
    };
    rows.value = (await getNotifications(params)).messages || [];
  } catch (error) {
    ElMessage.error(error?.message || "消息加载失败");
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  syncFiltersFromRoute();
  load();
});
watch(() => route.query, () => {
  syncFiltersFromRoute();
  load();
}, { deep: true });

async function toggleRead(row) {
  if (row.readAt) {
    await markNotificationUnread(row.id);
    row.readAt = null;
  } else {
    await markNotificationRead(row.id);
    row.readAt = new Date().toISOString();
  }
}
async function remove(row) { await deleteNotification(row.id); rows.value = rows.value.filter((item) => item.id !== row.id); }
async function allRead() { await markAllNotificationsRead(); await load(); ElMessage.success("全部消息已标记为已读"); }
async function clearRead() { await clearReadNotifications(); await load(); ElMessage.success("已清理全部已读消息"); }
async function action(row, name) {
  try {
    await notificationAction(row.id, name);
    await load();
    ElMessage.success({ accept: "已接受，将在 10 分钟后执行", reject: "已拒绝执行", execute: "已加入立即执行队列" }[name] || "操作完成");
  } catch (error) { ElMessage.error(error?.message || "操作失败"); }
}
function executionState(row) { return row.metadata?.execution?.state || "pending"; }
function openJob(row) { const jobId = row.metadata?.execution?.jobId; if (jobId) router.push(`/batch/jobs/${jobId}/edit`); }
</script>

<template>
  <section class="page notifications-page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">消息中心</p>
        <h1>通知与待办</h1>
        <p class="muted">普通消息和需要你确认的可执行提示词，都在这里处理。</p>
      </div>
      <div class="filters">
        <div class="filter-block"><span>阅读状态</span><el-radio-group v-model="statusFilter" size="small" @change="applyFilters"><el-radio-button value="all">全部</el-radio-button><el-radio-button value="unread">未读</el-radio-button><el-radio-button value="read">已读</el-radio-button></el-radio-group></div>
        <div class="filter-block"><span>消息类型</span><el-radio-group v-model="kindFilter" size="small" @change="applyFilters"><el-radio-button value="all">全部</el-radio-button><el-radio-button value="notification">普通消息</el-radio-button><el-radio-button value="executable-prompt">可执行</el-radio-button></el-radio-group></div>
        <div class="filter-actions"><el-button size="small" @click="allRead">全部已读</el-button><el-button size="small" @click="clearRead">清理已读</el-button></div>
      </div>
    </div>
    <div class="summary-strip"><span>当前列表 {{ rows.length }} 条</span><strong>{{ unreadCount }} 条未读</strong></div>
    <div v-loading="loading" class="notification-page-list">
      <el-empty v-if="!loading && !rows.length" description="当前条件下暂无消息" />
      <article v-for="row in rows" :key="row.id" :class="['notification-card',{unread:!row.readAt, executable: row.messageKind === 'executable-prompt'}]">
        <div class="notification-card__body" role="button" tabindex="0" @click="openMessage(row)" @keydown.enter="openMessage(row)"><div class="notification-card__title"><span v-if="!row.readAt" class="notification-card__dot" aria-hidden="true"></span><h3>{{ notificationTitle(row) }}</h3><div class="notification-card__labels"><span class="kind-label" :class="{ 'kind-label--executable': row.messageKind === 'executable-prompt' }">{{ notificationKindLabel(row.messageKind) }}</span></div></div><p class="notification-card__time">收到时间：{{ row.createdAt ? new Date(row.createdAt).toLocaleString('zh-CN', { hour12: false }) : '—' }}</p><p v-if="row.messageKind !== 'executable-prompt' || !isLongPrompt(row) || expandedPrompts.has(row.id)">{{ row.messageKind === 'executable-prompt' ? promptText(row) : notificationContent(row) }}</p><p v-else class="prompt-summary">{{ promptText(row).slice(0, 180) }}…</p><el-button v-if="row.messageKind === 'executable-prompt' && isLongPrompt(row)" link type="primary" class="prompt-toggle" @click.stop="togglePrompt(row.id)">{{ expandedPrompts.has(row.id) ? '收起提示词' : '展开完整提示词' }}</el-button><div v-if="row.messageKind === 'executable-prompt'" class="execution-state"><span>执行状态</span><strong>{{ executionStateLabel(executionState(row)) }}</strong><el-button v-if="row.metadata?.execution?.jobId" link type="primary" @click.stop="openJob(row)">查看任务</el-button></div></div>
        <div class="card-meta"><el-button link type="primary" @click="openMessage(row)">查看</el-button><el-button link @click="toggleRead(row)">{{ row.readAt ? '设为未读' : '标记已读' }}</el-button><template v-if="row.messageKind === 'executable-prompt' && executionState(row) === 'pending'"><el-button type="primary" link @click="action(row, 'accept')">接受</el-button><el-button type="warning" link @click="action(row, 'reject')">拒绝</el-button></template><el-button type="danger" link @click="remove(row)">删除</el-button></div>
      </article>
    </div>
    <el-dialog v-model="detailDialog.show" :title="detailDialog.row ? notificationTitle(detailDialog.row) : '消息详情'" width="min(720px, 92vw)" destroy-on-close>
      <div v-if="detailDialog.row" class="message-detail">
        <div class="message-detail__meta">
          <span class="kind-label" :class="{ 'kind-label--executable': detailDialog.row.messageKind === 'executable-prompt' }">{{ notificationKindLabel(detailDialog.row.messageKind) }}</span>
          <span v-if="detailDialog.row.createdAt" class="message-detail__time">{{ new Date(detailDialog.row.createdAt).toLocaleString() }}</span>
        </div>
        <div class="message-detail__content">{{ detailText(detailDialog.row) }}</div>
        <div v-if="detailDialog.row.messageKind === 'executable-prompt' && detailDialog.row.metadata?.execution?.jobId" class="message-detail__actions">
          <el-button type="primary" link @click="openJob(detailDialog.row)">查看关联任务</el-button>
        </div>
      </div>
    </el-dialog>
  </section>
</template>

<style scoped>
.page-heading { display: flex; justify-content: space-between; align-items: flex-end; gap: 24px; margin-bottom: 18px; }
.eyebrow { margin: 0 0 5px; color: var(--bh-cyan-deep); font-size: 11px; font-weight: 700; letter-spacing: .12em; }
.page-heading h1 { margin: 0 0 7px; color: var(--bh-ink); font-size: 24px; letter-spacing: -.03em; }
.muted { margin: 0; color: var(--bh-ink-soft); font-size: 13px; }
.notification-card__body { cursor: pointer; }
.notification-card__body:focus-visible { outline: 2px solid var(--bh-cyan-deep); outline-offset: 3px; border-radius: 8px; }
.notification-card__time { margin: -2px 0 10px; color: var(--bh-ink-soft); font-size: 12px; }
.filters { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; justify-content: flex-end; }
.filter-block { display: flex; flex-direction: column; gap: 5px; }
.filter-block > span { color: var(--bh-ink-soft); font-size: 11px; font-weight: 600; }
.filter-block :deep(.el-radio-group) { display: flex; }
.filter-block :deep(.el-radio-button) { flex: 1; }
.filter-block :deep(.el-radio-button__inner) { padding: 7px 10px; border-color: rgba(108, 122, 136, .22); box-shadow: none; color: var(--bh-ink-soft); font-size: 12px; }
.filter-block :deep(.el-radio-button__original-radio:checked + .el-radio-button__inner) { border-color: var(--bh-cyan-deep); background: var(--bh-cyan-deep); box-shadow: -1px 0 0 0 var(--bh-cyan-deep); color: #fff; }
.filter-actions { display: flex; gap: 6px; }
.filter-actions :deep(.el-button) { border-radius: 8px; font-size: 12px; }
.summary-strip { display: flex; justify-content: space-between; margin-bottom: 12px; padding: 10px 13px; border: 1px solid rgba(108, 122, 136, .18); border-radius: 10px; background: rgba(14, 138, 150, .04); color: var(--bh-ink-soft); font-size: 12px; }
.summary-strip strong { color: var(--bh-cyan-deep); font-weight: 650; }
.notification-card { display: flex; justify-content: space-between; gap: 20px; margin-bottom: 12px; padding: 17px 18px 13px; border: 1px solid rgba(108, 122, 136, .2); border-left: 3px solid transparent; border-radius: 14px; background: var(--bh-surface); box-shadow: 0 4px 16px rgba(38, 50, 61, .045); transition: border-color .15s, box-shadow .15s, transform .15s; }
.notification-card:hover { border-color: rgba(14, 138, 150, .3); box-shadow: 0 8px 22px rgba(38, 50, 61, .09); transform: translateY(-1px); }
.notification-card.unread { border-left-color: var(--bh-cyan); background: linear-gradient(135deg, rgba(14, 138, 150, .065), var(--bh-surface) 46%); }
.notification-card.executable { border-left-color: #d3942f; }
.notification-card__body { min-width: 0; flex: 1; }
.notification-card__title { display: flex; align-items: flex-start; gap: 8px; }
.notification-card__dot { width: 7px; height: 7px; margin-top: 7px; flex: none; border-radius: 50%; background: var(--bh-cyan); box-shadow: 0 0 0 3px rgba(14, 138, 150, .12); }
.notification-card h3 { margin: 0 0 8px; color: var(--bh-ink); font-size: 16px; line-height: 1.35; }
.notification-card__labels { display: flex; align-items: center; gap: 5px; margin-left: auto; }
.kind-label, .type-label { flex: none; padding: 4px 7px; border-radius: 7px; background: var(--el-fill-color-light); color: var(--bh-ink-soft); font-size: 10px; line-height: 1; white-space: nowrap; }
.kind-label--executable { background: rgba(211, 148, 47, .14); color: #9a6414; }
.type-label { background: rgba(108, 122, 136, .08); }
.notification-card p { margin: 0; color: var(--bh-ink-soft); line-height: 1.65; white-space: pre-wrap; }
.prompt-summary { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
.prompt-toggle { height: auto; margin: 2px 0 8px; padding: 0; font-size: 12px; }
.execution-state { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 10px; padding: 8px 10px; border-radius: 8px; background: rgba(211, 148, 47, .08); color: #8b621f; font-size: 12px; }
.execution-state strong { color: #9a6414; font-weight: 650; }
.card-meta { display: flex; align-items: flex-start; align-content: flex-start; gap: 5px; flex-wrap: wrap; justify-content: flex-end; white-space: nowrap; }
.card-meta :deep(.el-button) { min-height: 28px; margin-left: 0; padding: 4px 8px; border-radius: 7px; font-size: 12px; }
.card-meta :deep(.el-button--primary.is-link) { background: rgba(14, 138, 150, .1); color: var(--bh-cyan-deep); }
.card-meta :deep(.el-button--success.is-link) { background: rgba(103, 194, 58, .1); color: #4f9f31; }
.card-meta :deep(.el-button--warning.is-link) { background: rgba(211, 148, 47, .1); color: #9a6414; }
.card-meta :deep(.el-button--danger.is-link) { background: rgba(245, 108, 108, .08); color: #c45656; }
.message-detail__meta { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.message-detail__time { color: var(--bh-ink-soft); font-size: 12px; }
.message-detail__content { max-height: min(60vh, 560px); overflow: auto; padding: 14px 16px; border: 1px solid rgba(108, 122, 136, .16); border-radius: 10px; background: rgba(14, 138, 150, .035); color: var(--bh-ink); line-height: 1.75; white-space: pre-wrap; overflow-wrap: anywhere; }
@media (max-width: 900px) {
  .page-heading { align-items: flex-start; flex-direction: column; }
  .filters { width: 100%; justify-content: flex-start; }
}
@media (max-width: 640px) {
  .filter-block { width: 100%; }
  .filter-block :deep(.el-radio-group) { width: 100%; }
  .filter-block :deep(.el-radio-button) { flex: 1; }
  .filter-block :deep(.el-radio-button__inner) { width: 100%; }
  .filter-actions { width: 100%; }
  .filter-actions .el-button { flex: 1; }
  .notification-card { flex-direction: column; gap: 12px; }
  .notification-card__labels { margin-left: 0; }
  .card-meta { justify-content: flex-start; }
}
</style>
