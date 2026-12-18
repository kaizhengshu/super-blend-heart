<script setup>
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import MessageInbox from "../workflows/notifications/MessageInbox.vue";
import DesktopPreference from "../workflows/notifications/DesktopPreference.vue";
import { filters, statuses } from "../workflows/notifications/model.js";
import { unread } from "../workflows/notifications/inbox.js";

const route = useRoute();
const router = useRouter();
function filter(key, values) {
  return computed({
    get: () => typeof route.query[key] === "string" && Object.hasOwn(values, route.query[key]) ? route.query[key] : "all",
    set: value => router.replace({ path: "/notifications", query: {
      ...route.query, [key]: value === "all" ? undefined : value,
    } }),
  });
}
const kind = filter("messageKind", filters);
const status = filter("status", statuses);
</script>

<template>
  <section class="page notifications-page">
    <header class="notice-heading">
      <div>
        <h1>通知与待办 <span>{{ unread }} 条未读</span></h1>
        <p>流程提醒仅保存在本机。打开节点可查看最新进度，标为已读不会通过审批。</p>
      </div>
      <DesktopPreference />
    </header>
    <MessageInbox v-model:kind="kind" v-model:status="status" />
  </section>
</template>

<style scoped>
.notifications-page { width: 100%; max-width: 1160px; margin-inline: auto; min-width: 0; }
.notice-heading { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 10px; margin: 4px 0 22px; }
h1 { display: flex; align-items: center; gap: 12px; margin: 0 0 6px; color: var(--bh-ink); font-size: 24px; letter-spacing: -.025em; }
h1 span { padding: 5px 9px; border-radius: 99px; background: #0e8a9615; color: var(--bh-cyan-deep); font-size: 12px; font-weight: 600; letter-spacing: 0; }
p { margin: 0; color: var(--bh-ink-soft); font-size: 13px; line-height: 1.6; }
@media (max-width: 640px) {
  h1 { font-size: 21px; }
  .notice-heading { margin-bottom: 14px; }
}
</style>
