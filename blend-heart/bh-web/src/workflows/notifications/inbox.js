import { computed, ref, watch } from "vue";
import {
  clearReadNotifications,
  deleteNotification,
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
  notificationAction,
} from "../../api.js";
import { describe, listQuery } from "./model.js";

export const unread = ref(0);
export const changed = ref(0);
export const received = ref(0);

export async function openRun(router, row) {
  // Losing the read receipt must not stop a user from reaching their current task.
  if (!row.target) return;
  const failure = await router.push(row.target);
  if (failure && router.currentRoute.value.fullPath !== router.resolve(row.target).fullPath) return false;
  if (!row.readAt) {
    try {
      await markNotificationRead(row.id);
      changed.value++;
    } catch {
      ElMessage.warning("已打开流程，消息未能标记为已读");
    }
  }
  return true;
}

export function useInbox(kind, status, visible) {
  const rows = ref([]);
  const total = ref(0);
  const page = ref(1);
  const loading = ref(false);
  const error = ref("");
  const pending = ref(false);
  const limit = 20;
  const pages = computed(() => Math.max(1, Math.ceil(total.value / limit)));
  let version = 0;

  async function load(at = page.value, silent = false) {
    if (!visible.value) return;
    const request = ++version;
    if (!silent) loading.value = true;
    try {
      const data = await getNotifications(listQuery(kind.value, status.value, at, limit));
      if (version !== request) return;
      total.value = data.total;
      if (at > pages.value) return await load(pages.value, silent);
      page.value = at;
      rows.value = data.messages.map(describe);
      error.value = "";
    } catch {
      if (version === request) error.value = "消息暂时无法更新，连接恢复后会自动重试。";
    } finally {
      if (version === request) loading.value = false;
    }
  }

  watch([visible, kind, status], () => {
    version++;
    rows.value = [];
    total.value = 0;
    page.value = 1;
    load();
  }, { immediate: true });
  watch(changed, () => load(page.value, true));
  watch(received, () => {
    if (!loading.value && !pending.value) load(page.value, true);
  });

  async function update(fn, feedback) {
    if (pending.value) return;
    pending.value = true;
    try {
      await fn();
      changed.value++;
      if (feedback) ElMessage.success(feedback);
    } catch (e) {
      ElMessage.error(e?.message || "操作失败，请重试");
    } finally {
      pending.value = false;
    }
  }

  return {
    rows, total, loading, error, page, pages, pending, load,
    toggleRead: row => update(() => row.readAt ? markNotificationUnread(row.id) : markNotificationRead(row.id)),
    remove: row => update(() => deleteNotification(row.id)),
    readAll: () => update(markAllNotificationsRead, "全部消息已标记为已读"),
    clearRead: () => update(clearReadNotifications, "已清理全部已读消息"),
    action: (row, name) => row.prompt && update(() => notificationAction(row.id, name),
      name === "accept" ? "已接受，将在 10 分钟后执行" : "已拒绝执行"),
  };
}
