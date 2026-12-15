<script setup>
import { computed, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { Bell } from "@element-plus/icons-vue";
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

const props = defineProps({ modelValue: Boolean });
const emit = defineEmits(["update:modelValue", "changed"]);
const router = useRouter();
const rows = ref([]);
const loading = ref(false);
const statusFilter = ref("all");
const kindFilter = ref("all");
const detailVisible = ref(false);
const currentNotification = ref(null);
const unreadCount = computed(() => rows.value.filter((row) => !row.readAt).length);

function query() {
  return {
    status: statusFilter.value === "all" ? undefined : statusFilter.value,
    messageKind: kindFilter.value === "all" ? undefined : kindFilter.value,
  };
}

async function load() {
  loading.value = true;
  try {
    const data = await getNotifications(query());
    rows.value = data.messages || [];
  } catch (error) {
    ElMessage.error(error?.message || "消息加载失败");
  } finally {
    loading.value = false;
  }
}

watch(() => props.modelValue, (visible) => { if (visible) load(); });

async function read(row) {
  if (row.readAt) return;
  await markNotificationRead(row.id);
  row.readAt = new Date().toISOString();
  emit("changed");
}

function formatTime(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}

function openMessage(row) {
  read(row);
  currentNotification.value = row;
  detailVisible.value = true;
}

async function toggleRead(row) {
  if (row.readAt) {
    await markNotificationUnread(row.id);
    row.readAt = null;
  } else {
    await read(row);
  }
  emit("changed");
}

async function remove(row) {
  await deleteNotification(row.id);
  rows.value = rows.value.filter((item) => item.id !== row.id);
  emit("changed");
}

async function readAll() {
  await markAllNotificationsRead();
  await load();
  emit("changed");
  ElMessage.success("全部消息已标记为已读");
}

async function clearRead() {
  await clearReadNotifications();
  await load();
  emit("changed");
  ElMessage.success("已清理全部已读消息");
}

async function action(row, name) {
  try {
    await notificationAction(row.id, name);
    await load();
    emit("changed");
    const text = {
      accept: "已接受，将在 10 分钟后执行",
      reject: "已拒绝执行",
      execute: "已加入立即执行队列",
      cancel: "已取消执行",
    }[name] || "操作完成";
    ElMessage.success(text);
  } catch (error) {
    ElMessage.error(error?.message || "操作失败");
  }
}

function executionState(row) {
  return row.metadata?.execution?.state || "pending";
}

function openJob(row) {
  const jobId = row.metadata?.execution?.jobId;
  if (!jobId) return;
  emit("update:modelValue", false);
  router.push(`/batch/jobs/${jobId}/edit`);
}
</script>

<template>
  <el-drawer
    :model-value="modelValue"
    class="notice-drawer"
    size="440px"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template #header>
      <div class="notice-header">
        <div class="notice-title">
          <span class="notice-title__icon" aria-hidden="true"><Bell /></span>
          <div class="notice-title__copy">
            <span class="notice-title__eyebrow">通知中心</span>
            <strong>消息通知</strong>
          </div>
          <span class="notice-title__count">{{ unreadCount }} 条未读</span>
        </div>
        <p class="notice-title__hint">集中查看系统消息和需要你确认的任务。</p>
      </div>
    </template>

    <div class="notice-filter-panel">
      <div class="notice-filter-head">
        <strong>筛选消息</strong>
        <span>{{ rows.length }} 条</span>
      </div>
      <div class="notice-filter-row">
        <span>阅读状态</span>
        <el-radio-group v-model="statusFilter" size="small" @change="load">
          <el-radio-button value="all">全部</el-radio-button>
          <el-radio-button value="unread">未读</el-radio-button>
          <el-radio-button value="read">已读</el-radio-button>
        </el-radio-group>
      </div>
      <div class="notice-filter-row">
        <span>消息类型</span>
        <el-radio-group v-model="kindFilter" size="small" @change="load">
          <el-radio-button value="all">全部</el-radio-button>
          <el-radio-button value="notification">普通消息</el-radio-button>
          <el-radio-button value="executable-prompt">可执行</el-radio-button>
        </el-radio-group>
      </div>
      <div class="notice-batch-actions">
        <el-button link size="small" @click="readAll">全部设为已读</el-button>
        <el-button link size="small" @click="clearRead">清理已读</el-button>
      </div>
    </div>

    <el-empty v-if="!loading && !rows.length" description="当前条件下暂无消息" />
    <div v-loading="loading" class="notice-list">
      <article
        v-for="row in rows"
        :key="row.id"
        :class="['notice-item', { unread: !row.readAt, executable: row.messageKind === 'executable-prompt' }]"
        @click="openMessage(row)"
      >
        <div class="notice-item__head">
          <div class="notice-item__title-line">
            <span v-if="!row.readAt" class="notice-item__dot" aria-hidden="true"></span>
            <strong>{{ notificationTitle(row) }}</strong>
          </div>
          <div class="notice-item__time">{{ formatTime(row.createdAt || row.publishedAt) }}</div>
          <div class="notice-item__labels">
            <span class="notice-kind" :class="{ 'notice-kind--executable': row.messageKind === 'executable-prompt' }">{{ notificationKindLabel(row.messageKind) }}</span>
          </div>
        </div>
        <p>{{ notificationContent(row) }}</p>
        <div v-if="row.messageKind === 'executable-prompt'" class="notice-execution-state">
          <span>执行状态</span>
          <strong>{{ executionStateLabel(executionState(row)) }}</strong>
          <el-button v-if="row.metadata?.execution?.jobId" link size="small" @click.stop="openJob(row)">查看任务</el-button>
        </div>
        <div class="notice-item__actions">
          <el-button link size="small" @click.stop="toggleRead(row)">{{ row.readAt ? "设为未读" : "设为已读" }}</el-button>
          <template v-if="row.messageKind === 'executable-prompt' && executionState(row) === 'pending'">
            <el-button type="primary" link size="small" @click.stop="action(row, 'accept')">接受</el-button>
            <el-button type="warning" link size="small" @click.stop="action(row, 'reject')">拒绝</el-button>
          </template>
          <el-button link type="danger" size="small" @click.stop="remove(row)">删除</el-button>
        </div>
      </article>
    </div>

    <el-dialog
      v-model="detailVisible"
      title="消息详情"
      width="560px"
      destroy-on-close
      class="notice-detail-dialog"
      append-to-body
    >
      <div v-if="currentNotification" class="notice-detail">
        <div class="notice-detail__title">
          <strong>{{ notificationTitle(currentNotification) }}</strong>
          <el-tag size="small">{{ notificationKindLabel(currentNotification.messageKind) }}</el-tag>
        </div>
        <div class="notice-detail__meta">
          <span>收到时间：{{ formatTime(currentNotification.createdAt || currentNotification.publishedAt) }}</span>
          <span>状态：{{ currentNotification.readAt ? "已读" : "未读" }}</span>
        </div>
        <div class="notice-detail__content">
          <p>{{ notificationContent(currentNotification) }}</p>
        </div>
        <template v-if="currentNotification.messageKind === 'executable-prompt'">
          <div class="notice-detail__execution">
            <span>执行状态：</span>
            <strong>{{ executionStateLabel(executionState(currentNotification)) }}</strong>
          </div>
        </template>
      </div>
    </el-dialog>
  </el-drawer>
</template>

<style scoped>
.notice-drawer :deep(.el-drawer__header) { align-items: flex-start; margin-bottom: 0; padding: 20px 22px 14px; border-bottom: 1px solid var(--bh-line); }
.notice-drawer :deep(.el-drawer__body) { padding: 0 22px 24px; }
.notice-header { min-width: 0; flex: 1; }
.notice-title { display: flex; align-items: center; gap: 11px; min-width: 0; }
.notice-title__icon { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; flex: none; border-radius: 10px; color: var(--bh-cyan-deep); background: rgba(14, 138, 150, .11); }
.notice-title__icon :deep(svg) { width: 18px; height: 18px; }
.notice-title__copy { min-width: 0; }
.notice-title__eyebrow { display: block; margin-bottom: 2px; color: var(--bh-cyan-deep); font-size: 10px; font-weight: 700; letter-spacing: .12em; }
.notice-title strong { display: block; color: var(--bh-ink); font-size: 20px; line-height: 1.15; }
.notice-title__count { margin-left: auto; flex: none; padding: 5px 9px; border-radius: 999px; color: var(--bh-cyan-deep); background: rgba(14, 138, 150, .09); font-size: 12px; font-weight: 650; }
.notice-title__hint { margin: 10px 0 0 45px; color: var(--bh-ink-soft); font-size: 12px; line-height: 1.5; }
.notice-filter-panel { margin: 16px 0 14px; padding: 14px; border: 1px solid rgba(108, 122, 136, .2); border-radius: 14px; background: linear-gradient(180deg, rgba(14, 138, 150, .065), rgba(14, 138, 150, .025)); }
.notice-filter-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.notice-filter-head strong { color: var(--bh-ink); font-size: 13px; }
.notice-filter-head span { color: var(--bh-ink-soft); font-size: 11px; }
.notice-filter-row { display: grid; grid-template-columns: 64px 1fr; align-items: center; gap: 10px; margin-bottom: 10px; }
.notice-filter-row > span { color: var(--bh-ink-soft); font-size: 12px; font-weight: 600; }
.notice-filter-row :deep(.el-radio-group) { display: flex; width: 100%; }
.notice-filter-row :deep(.el-radio-button) { flex: 1; }
.notice-filter-row :deep(.el-radio-button__inner) { width: 100%; padding: 7px 8px; border-color: rgba(108, 122, 136, .22); box-shadow: none; color: var(--bh-ink-soft); font-size: 12px; }
.notice-filter-row :deep(.el-radio-button:first-child .el-radio-button__inner) { border-radius: 8px 0 0 8px; }
.notice-filter-row :deep(.el-radio-button:last-child .el-radio-button__inner) { border-radius: 0 8px 8px 0; }
.notice-filter-row :deep(.el-radio-button__original-radio:checked + .el-radio-button__inner) { border-color: var(--bh-cyan-deep); background: var(--bh-cyan-deep); box-shadow: -1px 0 0 0 var(--bh-cyan-deep); color: #fff; }
.notice-batch-actions { display: flex; justify-content: flex-end; gap: 6px; margin-top: 3px; padding-top: 10px; border-top: 1px solid rgba(108, 122, 136, .14); }
.notice-batch-actions :deep(.el-button) { min-height: 28px; padding: 4px 8px; color: var(--bh-cyan-deep); font-size: 12px; }
.notice-list { min-height: 80px; }
.notice-item { position: relative; margin-bottom: 12px; padding: 15px 16px 12px; border: 1px solid rgba(108, 122, 136, .2); border-left: 3px solid transparent; border-radius: 14px; background: var(--bh-surface); box-shadow: 0 4px 16px rgba(38, 50, 61, .045); cursor: pointer; transition: border-color .15s, box-shadow .15s, transform .15s; }
.notice-item:hover { border-color: rgba(14, 138, 150, .32); box-shadow: 0 8px 22px rgba(38, 50, 61, .09); transform: translateY(-1px); }
.notice-item.unread { border-left-color: var(--bh-cyan); background: linear-gradient(135deg, rgba(14, 138, 150, .065), var(--bh-surface) 46%); }
.notice-item.executable { border-left-color: #d3942f; }
.notice-item__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.notice-item__title-line { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.notice-item__time { color: var(--bh-ink-soft); font-size: 11px; }
.notice-item__dot { width: 7px; height: 7px; margin-top: 6px; flex: none; border-radius: 50%; background: var(--bh-cyan); box-shadow: 0 0 0 3px rgba(14, 138, 150, .12); }
.notice-item__head strong { color: var(--bh-ink); font-size: 14px; line-height: 1.45; }
.notice-item__labels { display: flex; align-items: center; justify-content: flex-end; gap: 5px; flex: none; }
.notice-kind, .notice-type { padding: 4px 7px; border-radius: 7px; background: var(--el-fill-color-light); color: var(--bh-ink-soft); font-size: 10px; line-height: 1; white-space: nowrap; }
.notice-kind--executable { background: rgba(211, 148, 47, .14); color: #9a6414; }
.notice-type { background: rgba(108, 122, 136, .08); }
.notice-item p { margin: 9px 0 11px; color: var(--bh-ink-soft); font-size: 13px; line-height: 1.6; white-space: pre-wrap; }
.notice-execution-state { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 0 11px; padding: 8px 10px; border-radius: 8px; background: rgba(211, 148, 47, .08); color: #8b621f; font-size: 12px; }
.notice-execution-state strong { color: #9a6414; font-weight: 650; }
.notice-item__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; padding-top: 10px; border-top: 1px solid rgba(108, 122, 136, .12); }
.notice-item__actions :deep(.el-button) { min-height: 28px; margin-left: 0; padding: 4px 8px; border-radius: 7px; font-size: 12px; }
.notice-item__actions :deep(.el-button--primary.is-link) { background: rgba(14, 138, 150, .1); color: var(--bh-cyan-deep); }
.notice-item__actions :deep(.el-button--success.is-link) { background: rgba(103, 194, 58, .1); color: #4f9f31; }
.notice-item__actions :deep(.el-button--warning.is-link) { background: rgba(211, 148, 47, .1); color: #9a6414; }
.notice-item__actions :deep(.el-button--danger.is-link) { margin-left: auto; background: rgba(245, 108, 108, .08); color: #c45656; }
.notice-detail-dialog :deep(.el-dialog__body) { padding: 14px 16px 16px; }
.notice-detail { display: flex; flex-direction: column; gap: 10px; }
.notice-detail__title { display: flex; align-items: center; gap: 8px; justify-content: space-between; }
.notice-detail__title strong { color: var(--bh-ink); font-size: 15px; line-height: 1.35; }
.notice-detail__meta { display: flex; flex-direction: column; gap: 4px; color: var(--bh-ink-soft); font-size: 12px; }
.notice-detail__content { border: 1px solid rgba(108, 122, 136, .2); padding: 10px; border-radius: 9px; background: var(--bh-surface-soft); color: var(--bh-ink-soft); line-height: 1.6; font-size: 13px; white-space: pre-wrap; max-height: 46vh; overflow: auto; }
.notice-detail__execution { color: #9a6414; font-size: 12px; display: flex; gap: 4px; align-items: center; }
@media (max-width: 520px) {
  .notice-drawer :deep(.el-drawer__header) { padding: 16px 16px 12px; }
  .notice-drawer :deep(.el-drawer__body) { padding-inline: 16px; }
  .notice-title__hint { margin-left: 45px; }
  .notice-filter-row { grid-template-columns: 1fr; }
  .notice-filter-row :deep(.el-radio-group) { width: 100%; }
  .notice-item__head { display: block; }
  .notice-item__labels { justify-content: flex-start; margin-top: 8px; }
  .notice-item__actions :deep(.el-button--danger.is-link) { margin-left: 0; }
}
</style>
