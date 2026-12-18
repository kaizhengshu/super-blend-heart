import { ref } from "vue";

const key = "bh.workflow.desktop";
export const desktop = ref(false);
export const permission = ref("unsupported");

export function readDesktop() {
  permission.value = window.Notification?.permission ?? "unsupported";
  try { desktop.value = permission.value === "granted" && localStorage.getItem(key) === "on"; }
  catch { desktop.value = false; }
}

// The permission prompt is reachable only from the user's switch.
export async function toggleDesktop() {
  try {
    if (desktop.value) {
      localStorage.removeItem(key);
    } else {
      const result = permission.value === "granted" ? "granted" : await window.Notification.requestPermission();
      if (result === "granted") localStorage.setItem(key, "on");
    }
    readDesktop();
  } catch {
    ElMessage.warning("此浏览器无法启用桌面提醒，仍会显示网页待办");
  }
}

export function desktopAlert(count, open) {
  if (!desktop.value) return false;
  try {
    // Leave business details off the lock screen.
    const notice = new window.Notification("BH · 流程待办", {
      body: "有 " + count + " 条新提醒，打开工作台查看。", tag: "bh-workflow", silent: true,
    });
    notice.onclick = () => { notice.close(); window.focus(); open(); };
    return true;
  } catch {
    return false;
  }
}
