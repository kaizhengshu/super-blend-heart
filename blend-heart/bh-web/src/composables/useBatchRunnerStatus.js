import { onMounted, onUnmounted, ref, watch } from "vue";
import { getHealth, restartBatchOpencode, stopBatchOpencode, disableBatchStub } from "../api";

const POLL_MS = 60_000;

/**
 * 控制台顶栏：每分钟探测 OpenCode / stub（GET /health）。融融与跑批共用这一条。
 * @param {import('vue').Ref<boolean>|import('vue').ComputedRef<boolean>} [active]
 */
export function useBatchRunnerStatus(active) {
  const health = ref(null);
  const loading = ref(false);
  const restarting = ref(false);
  const stopping = ref(false);
  const lastCheckedAt = ref(null);
  /** 用户点了关闭后，轮询不得把残留探测结果刷回「已连接」 */
  let userClosed = false;
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;

  function forceClosedHealth(prev) {
    return {
      ...(prev || {}),
      batch: { ...(prev?.batch || {}), stub: false },
      opencode: {
        ok: false,
        status: "down",
        error: prev?.opencode?.error || "已关闭",
        managed: true,
      },
      degraded: true,
    };
  }

  async function refresh() {
    loading.value = true;
    try {
      const next = await getHealth();
      health.value = userClosed && next?.opencode?.ok ? forceClosedHealth(next) : next;
      lastCheckedAt.value = Date.now();
    } catch (e) {
      health.value = {
        degraded: true,
        batch: { stub: true },
        opencode: { ok: false, error: String(e?.message || e) },
      };
      lastCheckedAt.value = Date.now();
      return health.value;
    } finally {
      loading.value = false;
    }
  }

  function start() {
    stop();
    refresh();
    timer = setInterval(refresh, POLL_MS);
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  watch(
    active,
    (on) => {
      if (on) start();
      else stop();
    },
    { immediate: true },
  );

  onUnmounted(stop);

  async function restart() {
    restarting.value = true;
    userClosed = false;
    try {
      const body = await restartBatchOpencode();
      mergeOpencodeHealth(body);
      if (!body?.opencode) await refresh();
      lastCheckedAt.value = Date.now();
      return body;
    } catch (e) {
      await refresh();
      throw e;
    } finally {
      restarting.value = false;
    }
  }

  function mergeOpencodeHealth(body) {
    if (body?.opencode) {
      health.value = {
        ...(health.value || {}),
        batch: { ...(health.value?.batch || {}), stub: false },
        opencode: body.opencode,
        degraded: !body.opencode.ok,
      };
    }
  }

  async function stopClient() {
    stopping.value = true;
    userClosed = true;
    try {
      const body = await stopBatchOpencode();
      health.value = forceClosedHealth({
        ...(health.value || {}),
        opencode: { ...(health.value?.opencode || {}), error: body?.opencode?.error || "已关闭" },
      });
      lastCheckedAt.value = Date.now();
      return body;
    } catch (e) {
      await refresh();
      throw e;
    } finally {
      stopping.value = false;
    }
  }

  async function disableStub() {
    try {
      const body = await disableBatchStub();
      health.value = {
        ...(health.value || {}),
        batch: { ...(health.value?.batch || {}), stub: false },
      };
      lastCheckedAt.value = Date.now();
      await refresh();
      return body;
    } catch (e) {
      await refresh();
      throw e;
    }
  }

  return { health, loading, restarting, stopping, lastCheckedAt, refresh, restart, stopClient, disableStub };
}

export function isStubRunOutput(text) {
  return typeof text === "string" && /\[stub\]/i.test(text);
}

export function isOpencodeRunError(text) {
  return typeof text === "string" && /OpenCode unreachable/i.test(text);
}
