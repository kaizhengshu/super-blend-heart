import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getNotifications, getNotificationUnreadCount } from "../../api.js";
import { describe, inboxRoute } from "./model.js";
import { changed, received, unread, openRun } from "./inbox.js";
import { desktopAlert, readDesktop } from "./desktop.js";

const key = "bh.workflow.seen.v1";
let remembered = [];

// Across tabs claim only reminders we actually displayed. Store IDs, never text.
function presentOnce(items, show) {
  if (!items.length) return;
  function claim() {
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(saved)) remembered = saved;
    } catch { /* browser storage can be disabled */ }
    const fresh = items.filter(r => !remembered.includes(r.id));
    if (!fresh.length || !show(fresh)) return;
    remembered = [...fresh.map(r => r.id), ...remembered].slice(0, 800);
    try { localStorage.setItem(key, JSON.stringify(remembered)); }
    catch { /* still deduplicate within this page */ }
  }
  return navigator.locks ? navigator.locks.request(key, claim).catch(claim) : claim();
}

// Filtering to another category must not consume an unseen workflow alert.
export function displayed(rows) {
  if (!document.hidden) presentOnce(rows.filter(r => r.active && !r.readAt), () => true);
}

export function useReminders(drawer) {
  const route = useRoute();
  const router = useRouter();
  const alerts = ref([]);
  const offline = ref(false);
  let timer, sequence = 0;
  const dismiss = () => { alerts.value = []; };

  function open(rows) {
    dismiss();
    if (rows.length === 1) return openRun(router, rows[0]);
    return router.push(inboxRoute("workflow", "unread"));
  }

  function present(rows) {
    if (document.hidden) return desktopAlert(rows.length, () => open(rows));
    if (drawer.value || (route.path === "/notifications" && route.query.status !== "read" &&
        (!route.query.messageKind || route.query.messageKind === "workflow"))) return false;
    const visible = rows.filter(r => r.target.path !== route.path || r.target.query.node !== route.query.node || r.target.query.proposal !== route.query.proposal);
    if (visible.length) alerts.value = [...visible, ...alerts.value];
    return true;
  }

  async function refresh() {
    const request = ++sequence;
    clearTimeout(timer);
    readDesktop();
    try {
      const [badge, data] = await Promise.allSettled([
        getNotificationUnreadCount(),
        getNotifications({ source: "workflow", status: "unread", limit: 50 }),
      ]);
      if (request !== sequence) return;
      // A reviewed task may already have been read. An unchanged badge is
      // not proof that a visible message is still actionable.
      if (!document.hidden) received.value++;
      if (badge.status === "fulfilled") unread.value = badge.value.count;
      offline.value = badge.status === "rejected" || data.status === "rejected";
      if (data.status === "rejected") return;
      const rows = data.value.messages.map(describe).filter(row => row.active && !row.readAt);
      const valid = alerts.value.filter(row => rows.some(r => r.id === row.id));
      if (valid.length !== alerts.value.length) alerts.value = valid;
      if (rows.length) await presentOnce(rows, fresh => request === sequence && present(fresh));
    } catch {
      if (request === sequence) offline.value = true;
    } finally {
      if (request === sequence) timer = setTimeout(refresh, document.hidden ? 20000 : 8000);
    }
  }

  watch(changed, refresh);
  watch(drawer, value => { if (value) dismiss(); refresh(); });
  watch(() => route.fullPath, dismiss);
  onMounted(() => {
    refresh();
    for (const event of ["focus", "online", "pageshow"]) window.addEventListener(event, refresh);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("storage", readDesktop);
  });
  onBeforeUnmount(() => {
    sequence++;
    clearTimeout(timer);
    for (const event of ["focus", "online", "pageshow"]) window.removeEventListener(event, refresh);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("storage", readDesktop);
  });
  return { alerts, offline, dismiss, open };
}
