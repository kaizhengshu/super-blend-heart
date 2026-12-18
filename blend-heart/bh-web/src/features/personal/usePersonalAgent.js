import { computed, onMounted, onUnmounted, ref } from "vue";
import { personalApi } from "./api.js";

// The personal desk owns its API lifecycle; streaming chat keeps its shared store.
export function usePersonalAgent() {
  const state = ref(null);
  const error = ref("");
  const loading = ref(true);
  const busy = ref("");
  const notice = ref("");
  const unread = computed(() => (state.value?.inbox || []).filter((item) => !item.readAt).length);
  let timer;
  let fetching = false;
  let disposed = false;
  let revision = 0;

  async function refresh({ silent = false } = {}) {
    if (fetching || disposed) return;
    fetching = true;
    const expectedRevision = revision;
    if (!silent) error.value = "";
    try {
      const data = await personalApi.get();
      if (!disposed && expectedRevision === revision) { state.value = data; error.value = ""; }
    } catch (cause) {
      if (!disposed) error.value = cause.message || "暂时无法读取个人空间，请重试。";
    } finally {
      fetching = false;
      loading.value = false;
    }
  }

  async function act(key, operation, message = "已保存") {
    if (busy.value) return false;
    busy.value = key;
    error.value = "";
    notice.value = "";
    revision++;
    try {
      const result = await operation();
      // Wait for an earlier read before fetching the mutation's current state.
      while (fetching && !disposed) await new Promise((resolve) => setTimeout(resolve, 25));
      await refresh({ silent: true });
      if (message) notice.value = message;
      return result ?? true;
    } catch (cause) {
      error.value = cause.message || "操作未完成，请重试。";
      return false;
    } finally {
      busy.value = "";
    }
  }

  async function checkNow() {
    return act("tick", async () => {
      const result = await personalApi.tick();
      notice.value = result.busy ? "融融已经在处理事项，稍后会回报。" : "已检查到期事项，执行结果会出现在今日消息。";
      return result;
    }, "");
  }

  onMounted(() => {
    void refresh();
    timer = setInterval(() => {
      if (!document.hidden && !busy.value) void refresh({ silent: true });
    }, 10000);
  });
  onUnmounted(() => { disposed = true; clearInterval(timer); });
  return { state, error, loading, busy, notice, unread, refresh, act, checkNow };
}
