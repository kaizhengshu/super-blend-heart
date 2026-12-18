<script setup>
import { computed, ref, toRef, watch } from "vue";
import { useRouter } from "vue-router";
import { ArrowLeft, ArrowRight, Refresh } from "@element-plus/icons-vue";
import { executionStateLabel } from "../../copy/notificationLabels.js";
import { filters, statuses } from "./model.js";
import { openRun, useInbox } from "./inbox.js";
import { displayed } from "./reminders.js";

const props = defineProps({ compact: Boolean, visible: { type: Boolean, default: true } });
const emit = defineEmits(["leave"]);
const kind = defineModel("kind", { default: "all" });
const status = defineModel("status", { default: "all" });
const router = useRouter();
const { rows, total, loading, error, page, pages, pending, load, toggleRead, remove, readAll, clearRead, action } =
  useInbox(kind, status, toRef(props, "visible"));
const detail = ref(null);
const expanded = ref(new Set());
const scrolling = ref();
const executionState = row => row.metadata?.execution?.state || "pending";
const long = row => row.prompt && row.body.length > 180;
const className = computed(() => props.compact ? "notice-list compact" : "notification-page-list");
watch(rows, value => { if (props.visible) displayed(value); }, { flush: "post" });

function original(row) {
  detail.value = row;
  if (props.compact && !row.readAt) toggleRead(row);
}
async function open(row) {
  if (!row.target) return original(row);
  if (await openRun(router, row)) emit("leave");
}
function openJob(row) {
  const id = row.metadata?.execution?.jobId;
  if (!id) return;
  emit("leave");
  router.push("/batch/jobs/" + encodeURIComponent(id) + "/edit");
}
async function turn(to) {
  await load(to);
  scrolling.value?.focus();
  scrolling.value?.scrollIntoView({ block: "start" });
}
</script>

<template>
  <section ref="scrolling" tabindex="-1" :class="className" :aria-busy="loading">
    <div class="notice-filters">
      <div class="notice-filter-row">
        <span>消息类型</span>
        <el-radio-group v-model="kind" size="small" aria-label="消息类型">
          <el-radio-button v-for="(text, value) in filters" :key="value" :value="value">{{ text }}</el-radio-button>
        </el-radio-group>
      </div>
      <div class="notice-filter-row">
        <span>阅读状态</span>
        <el-radio-group v-model="status" size="small" aria-label="阅读状态">
          <el-radio-button v-for="(text, value) in statuses" :key="value" :value="value">{{ text }}</el-radio-button>
        </el-radio-group>
      </div>
      <div class="notice-batch">
        <span>共 {{ total }} 条</span>
        <el-button link :disabled="pending" @click="readAll">全部设为已读</el-button>
        <el-popconfirm title="清理所有类型的已读消息？流程状态不会改变。" confirm-button-text="清理" cancel-button-text="取消"
          width="245" @confirm="clearRead">
          <template #reference><el-button link :disabled="pending">清理已读</el-button></template>
        </el-popconfirm>
        <el-button link aria-label="刷新消息" :icon="Refresh" :disabled="loading" @click="load()" />
      </div>
    </div>
    <div v-if="error" class="notice-error" role="status">
      {{ error }} <el-button link type="primary" @click="load()">重试</el-button>
    </div>
    <div v-loading="loading" class="notice-content">
      <el-empty v-if="!loading && !error && !rows.length" :image-size="72" description="当前条件下暂无消息" />
      <article v-for="row in rows" :key="row.id"
        :class="['notification-card', { 'notice-item': compact, unread: !row.readAt, active: row.active }]">
        <div class="notice-body">
          <button type="button" class="notice-message" @click="open(row)">
            <span class="notice-meta">
              <span v-if="!row.readAt" class="notice-dot" aria-label="未读"></span>
              <span class="kind-label" :class="{ attention: row.active || row.prompt }">{{ row.label }}</span>
              <time :datetime="row.createdAt || row.publishedAt">{{ row.time }}</time>
            </span>
            <strong>{{ row.heading }}</strong>
            <span class="notice-summary" :class="{ clipped: compact && !expanded.has(row.id) }">{{
              long(row) && !expanded.has(row.id) ? row.body.slice(0, 180) + '…' : row.body
            }}</span>
          </button>
          <template v-if="row.prompt">
            <el-button v-if="long(row)" link type="primary" @click="expanded.has(row.id) ? expanded.delete(row.id) : expanded.add(row.id)">
              {{ expanded.has(row.id) ? "收起提示词" : "展开完整提示词" }}
            </el-button>
            <div class="execution-state">
              执行状态 <strong>{{ executionStateLabel(executionState(row)) }}</strong>
              <el-button v-if="row.metadata?.execution?.jobId" link @click="openJob(row)">查看任务</el-button>
            </div>
          </template>
        </div>
        <div class="notice-actions">
          <el-button link type="primary" @click="open(row)">{{ row.action }}</el-button>
          <el-button v-if="row.target" link @click="original(row)">原消息</el-button>
          <template v-if="row.prompt && executionState(row) === 'pending'">
            <el-button type="primary" link :disabled="pending" @click="action(row, 'accept')">接受</el-button>
            <el-button type="warning" link :disabled="pending" @click="action(row, 'reject')">拒绝</el-button>
          </template>
          <el-button link :disabled="pending" @click="toggleRead(row)">{{ row.readAt ? "设为未读" : "设为已读" }}</el-button>
          <el-button v-if="!row.seedId" link class="notice-remove" :disabled="pending" @click="remove(row)">删除</el-button>
        </div>
      </article>
    </div>
    <nav v-if="pages > 1" class="notice-pages" aria-label="消息分页">
      <el-button :icon="ArrowLeft" :disabled="page === 1 || loading" @click="turn(page - 1)">上一页</el-button>
      <span>{{ page }} / {{ pages }}</span>
      <el-button :disabled="page === pages || loading" @click="turn(page + 1)">下一页<ArrowRight /></el-button>
    </nav>
    <el-dialog :model-value="!!detail" :title="detail?.heading || '消息详情'" width="min(650px, 92vw)" destroy-on-close
      append-to-body class="notice-detail-dialog" @update:model-value="detail = null">
      <div v-if="detail" class="notice-detail">
        <div class="notice-meta">
          <span class="kind-label">{{ detail.flow ? "流程提醒" : detail.label }}</span>
          <time>{{ detail.time }}</time>
        </div>
        <p>{{ detail.original }}</p>
        <div v-if="detail.prompt" class="execution-state">
          执行状态 <strong>{{ executionStateLabel(executionState(detail)) }}</strong>
          <el-button v-if="detail.metadata?.execution?.jobId" link @click="openJob(detail)">查看关联任务</el-button>
        </div>
      </div>
    </el-dialog>
  </section>
</template>

<style scoped>
section { min-width: 0; outline: none; scroll-margin-top: 24px; }
.notice-filters, .notice-filter-row, .notice-batch, .notice-actions, .notice-meta, .notice-pages, .execution-state {
  display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
}
.notice-filters { gap: 12px 22px; margin-bottom: 16px; font-size: 12px; color: var(--bh-ink-soft); }
.notice-filter-row :deep(.el-radio-button__inner) { padding: 8px 11px; font: inherit; font-size: 12px; }
.notice-filter-row :deep(.el-radio-group) { --el-color-primary: var(--bh-cyan-deep, #07717e); }
.notice-filter-row :deep(.el-radio-button__original-radio:focus-visible + span) { outline: 2px solid var(--bh-cyan-deep); outline-offset: 3px; }
.notice-batch { margin-left: auto; gap: 5px; }
.notice-batch > span { margin-right: 6px; }
.notice-batch :deep(.el-button), .notice-actions :deep(.el-button), .execution-state :deep(.el-button) {
  min-height: 30px; margin: 0; padding: 5px 7px; border-radius: 7px; font-size: 12px;
}
.notice-batch :deep(.el-button:hover), .notice-actions :deep(.el-button:hover) { background: #61798b0e; }
.notice-error { margin-bottom: 12px; font-size: 13px; color: #9b5a20; }
.notice-content { min-height: 80px; }
.notification-page-list { padding-bottom: 74px; }
.notification-card {
  display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 10px; padding: 17px 18px;
  border: 1px solid var(--bh-line); border-radius: 14px; background: var(--bh-surface); color: var(--bh-ink);
}
.notification-card:hover, .notification-card:focus-within { border-color: #0e8a9660; }
.notification-card.unread { border-left: 3px solid var(--bh-cyan); padding-left: 16px; }
.notice-body { min-width: 0; flex: 1; }
.notice-message { width: 100%; display: block; text-align: left; padding: 0; background: none; border: 0; color: inherit; cursor: pointer; font: inherit; overflow-wrap: anywhere; }
.notice-message:focus-visible, section :deep(.el-button:focus-visible) { outline: 2px solid var(--bh-cyan-deep); outline-offset: 3px; border-radius: 5px; }
.notice-meta { font-size: 12px; line-height: 1.5; color: var(--bh-ink-soft); }
.notice-dot { width: 7px; height: 7px; border-radius: 50%; background: var(--bh-cyan); }
.kind-label { font-size: 12px; font-weight: 600; background: #64748b0f; padding: 2px 7px; border-radius: 6px; }
.kind-label.attention { background: #d3942f1c; color: #916313; }
.notice-message strong { display: block; font-size: 16px; line-height: 1.5; margin: 7px 0 4px; }
.notice-summary { display: block; color: var(--bh-ink-soft); font-size: 13px; line-height: 1.65; white-space: pre-wrap; }
.notice-summary.clipped { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
.execution-state { margin-top: 8px; font-size: 12px; color: #916313; }
.notice-actions { flex-shrink: 0; gap: 3px; }
.notice-actions :deep(.el-button--primary.is-link) { background: #0e8a9612; color: var(--bh-cyan-deep); }
.notice-actions :deep(.el-button--primary.is-link:hover) { background: #0e8a9620; }
.notice-remove:hover { color: var(--el-color-danger); }
.notice-pages { justify-content: center; font-size: 12px; padding-top: 8px; gap: 16px; }
.notice-pages svg { margin-left: 5px; width: 14px; }
.notice-detail p { color: var(--bh-ink); background: var(--bh-surface-soft); padding: 14px; max-height: 52vh; line-height: 1.7; overflow: auto; border-radius: 9px; white-space: pre-wrap; overflow-wrap: anywhere; }
.compact .notice-filters { gap: 10px; }
.compact .notice-filter-row { width: 100%; justify-content: space-between; }
.compact .notice-filter-row :deep(.el-radio-button__inner) { padding-inline: 9px; }
.compact .notice-batch { width: 100%; justify-content: flex-end; border-top: 1px solid var(--bh-line); padding-top: 8px; }
.compact .notice-batch > span { margin-right: auto; }
.compact .notification-card { align-items: stretch; flex-direction: column; gap: 10px; padding: 14px 14px 10px; }
.compact .notification-card.unread { padding-left: 12px; }
.compact .notice-message strong { font-size: 15px; }
.compact .notice-remove { margin-left: auto; }
@media (max-width: 960px) {
  .notification-card { flex-direction: column; align-items: stretch; gap: 10px; }
  .notice-batch { margin-left: 0; }
}
@media (max-width: 640px) {
  .notice-filter-row, .notice-batch { width: 100%; justify-content: space-between; }
  .notice-filter-row :deep(.el-radio-button__inner) { padding-inline: 8px; }
  .notice-batch > span { margin-right: auto; }
  .notice-actions :deep(.el-button) { min-height: 34px; }
  .notification-card { padding: 14px; }
  .notification-card.unread { padding-left: 12px; }
}
@media (max-width: 370px) {
  .notice-filter-row > span { display: none; }
  .notice-filter-row :deep(.el-radio-group) { width: 100%; }
  .notice-filter-row :deep(.el-radio-button) { flex: 1; }
  .notice-filter-row :deep(.el-radio-button__inner) { width: 100%; }
}
</style>
