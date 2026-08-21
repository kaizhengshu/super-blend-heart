import { nextTick, ref, watch } from "vue";

const NEAR_BOTTOM_PX = 48;

/**
 * 贴底跟随：有新消息且人还在底部才滚到最新；往上翻历史时不拽回去。
 * @param {import('vue').Ref<unknown[]>} log
 * @param {import('vue').Ref<unknown>[]} [extras] 如思考中，仅在贴底时跟着滚
 */
export function useChatLogScroll(log, extras = []) {
  const logEl = ref(null);
  const follow = ref(true);

  function isNearBottom(el) {
    return el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
  }

  function onScroll() {
    const el = logEl.value;
    if (!el) return;
    follow.value = isNearBottom(el);
  }

  function scrollToLatest() {
    follow.value = true;
    nextTick(() => {
      const el = logEl.value;
      if (!el) return;
      el.scrollTop = el.scrollHeight;
      follow.value = true;
    });
  }

  function scrollIfFollowing() {
    if (!follow.value) return;
    nextTick(() => {
      const el = logEl.value;
      if (!el || !follow.value) return;
      el.scrollTop = el.scrollHeight;
    });
  }

  watch(
    () => [log.value.length, log.value[log.value.length - 1]?.text, log.value[log.value.length - 1]?.role],
    (now, prev) => {
      const len = Number(now[0] || 0);
      const prevLen = Number(prev?.[0] || 0);
      const lastRole = now[2];
      if (lastRole === "user" && len > prevLen) {
        scrollToLatest();
        return;
      }
      if (!prev || len !== prevLen || now[1] !== prev[1]) {
        scrollIfFollowing();
      }
    },
    { flush: "post" },
  );

  if (extras.length) {
    watch(
      () => extras.map((e) => e.value),
      () => scrollIfFollowing(),
      { flush: "post" },
    );
  }

  return { logEl, scrollToLatest, onScroll };
}
