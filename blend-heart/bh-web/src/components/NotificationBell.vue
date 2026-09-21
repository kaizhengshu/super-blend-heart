<script setup>
import { onBeforeUnmount, onMounted, ref } from "vue";
import { Bell } from "@element-plus/icons-vue";
import { getNotificationUnreadCount } from "../api.js";
import NotificationDrawer from "./NotificationDrawer.vue";

const unread = ref(0);
const open = ref(false);
let timer;
async function refresh() {
  try { unread.value = Number((await getNotificationUnreadCount()).count || 0); } catch { /* 控制台重启时保留旧数 */ }
}
function show() { open.value = true; refresh(); }
onMounted(() => { refresh(); timer = setInterval(refresh, 20000); });
onBeforeUnmount(() => { if (timer) clearInterval(timer); });
</script>

<template>
  <button class="notification-bell" type="button" aria-label="打开消息通知" title="消息通知" @click="show">
    <Bell class="notification-bell__icon" aria-hidden="true" />
    <span v-if="unread" class="notification-bell__badge">{{ unread > 99 ? '99+' : unread }}</span>
  </button>
  <NotificationDrawer v-model="open" @changed="refresh" />
</template>

<style scoped>
.notification-bell {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid rgba(108, 122, 136, 0.22);
  border-radius: 13px;
  background: linear-gradient(180deg, #ffffff 0%, #fbfcfd 100%);
  box-shadow: 0 4px 14px rgba(38, 50, 61, 0.06);
  cursor: pointer;
  line-height: 1;
  transition: border-color .15s, box-shadow .15s, transform .15s;
}
.notification-bell__icon {
  width: 21px;
  height: 21px;
  color: var(--bh-ink);
  transition: color .15s, transform .15s;
}
.notification-bell:hover {
  border-color: rgba(14,138,150,.38);
  box-shadow: 0 6px 18px rgba(38, 50, 61, 0.11);
  transform: translateY(-1px);
}
.notification-bell:hover .notification-bell__icon,
.notification-bell:focus-visible .notification-bell__icon { color: var(--bh-cyan-deep); }
.notification-bell:focus-visible { outline: 2px solid rgba(14,138,150,.32); outline-offset: 3px; }
.notification-bell__badge {
  position: absolute;
  top: -9px;
  right: -9px;
  min-width: 22px;
  height: 22px;
  border: 2px solid var(--bh-surface);
  border-radius: 999px;
  padding: 0 5px;
  background: #cf4c54;
  color: white;
  box-shadow: 0 2px 7px rgba(156, 45, 53, .25);
  font: 12px/18px ui-sans-serif, system-ui, sans-serif;
  font-weight: 700;
}
</style>
