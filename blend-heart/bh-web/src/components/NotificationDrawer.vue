<script setup>
import { ref } from "vue";
import { useRouter } from "vue-router";
import { ArrowRight, Bell } from "@element-plus/icons-vue";
import { unread } from "../workflows/notifications/inbox.js";
import { inboxRoute } from "../workflows/notifications/model.js";
import MessageInbox from "../workflows/notifications/MessageInbox.vue";
import DesktopPreference from "../workflows/notifications/DesktopPreference.vue";

const visible = defineModel({ type: Boolean });
const kind = ref("all");
const status = ref("all");
const router = useRouter();
function center() {
  visible.value = false;
  router.push(inboxRoute(kind.value, status.value));
}
</script>

<template>
  <el-drawer v-model="visible" class="notice-drawer" title="消息通知" size="min(100vw, 450px)" destroy-on-close>
    <template #header="{ titleId, titleClass }">
      <div class="notice-title">
        <span class="notice-icon"><Bell aria-hidden="true" /></span>
        <h2 :id="titleId" :class="titleClass">消息通知</h2>
        <span class="notice-count">{{ unread }} 条未读</span>
      </div>
    </template>
    <MessageInbox v-model:kind="kind" v-model:status="status" :visible="visible" compact @leave="visible = false" />
    <template #footer>
      <div class="notice-footer">
        <DesktopPreference />
        <el-button type="primary" link @click="center">打开消息中心<ArrowRight aria-hidden="true" /></el-button>
      </div>
    </template>
  </el-drawer>
</template>

<style scoped>
.notice-title, .notice-footer { display: flex; align-items: center; gap: 10px; min-width: 0; }
.notice-title { flex: 1; }
.notice-title h2 { color: var(--bh-ink); margin: 0; font-size: 18px; line-height: 1.5; font-weight: 650; }
.notice-icon { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; color: var(--bh-cyan-deep); background: #0e8a9615; }
.notice-icon svg { width: 18px; }
.notice-count { font-size: 12px; color: var(--bh-ink-soft); }
.notice-footer { justify-content: space-between; border-top: 1px solid var(--bh-line); padding-top: 12px; flex-wrap: wrap; }
.notice-footer svg { width: 13px; margin-left: 4px; }
.notice-footer :deep(.el-button) { color: var(--bh-cyan-deep); font-size: 13px; min-height: 34px; }
:global(.notice-drawer .el-drawer__header) { margin-bottom: 0; padding: 18px 20px 14px; }
:global(.notice-drawer .el-drawer__body) { padding: 6px 20px 16px; }
:global(.notice-drawer .el-drawer__footer) { padding-top: 0; }
</style>
