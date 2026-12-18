import { onScopeDispose, ref, watch } from "vue";

const BOTTOM_PX = 10;

/** Follow real layout changes; wheel/selection/history reading always remain under user control. */
export function useChatLogScroll(log, extras = []) {
  const logEl = ref(null);
  const following = ref(true);
  const hasUnseen = ref(false);
  let frame;
  let programmatic = { top: 0, at: 0 };

  function selected() {
    const selection = globalThis.getSelection?.();
    return Boolean(selection && !selection.isCollapsed && logEl.value?.contains(selection.anchorNode));
  }
  function writeBottom(force = false) {
    const el = logEl.value;
    if (!el || !following.value || !force && selected()) return;
    // No smooth chasing animation: write in the layout/resize frame, like the native client.
    el.scrollTop = el.scrollHeight;
    programmatic = { top: el.scrollTop, at: performance.now() };
    hasUnseen.value = false;
  }
  function schedule() {
    if (!following.value || frame) return;
    frame = requestAnimationFrame(() => { frame = null; writeBottom(); });
  }
  function pause() { following.value = false; }
  function onScroll() {
    const el = logEl.value;
    if (!el) return;
    if (selected()) { pause(); return; }
    if (el.scrollHeight - el.scrollTop - el.clientHeight <= BOTTOM_PX) {
      following.value = true; hasUnseen.value = false; return;
    }
    if (performance.now() - programmatic.at < 1500 && Math.abs(el.scrollTop - programmatic.top) <= 2) return;
    pause();
  }
  function scrollToLatest() {
    const selection = globalThis.getSelection?.();
    if (selected()) selection.removeAllRanges();
    following.value = true; hasUnseen.value = false;
    schedule();
  }
  function nestedScroll(target, deltaY, deltaX = 0) {
    const nested = target?.closest?.('[data-scrollable]');
    if (!nested || nested === logEl.value) return false;
    return Math.abs(deltaY) >= Math.abs(deltaX) ? nested.scrollHeight > nested.clientHeight + 1 : nested.scrollWidth > nested.clientWidth + 1;
  }

  watch(logEl, (el, _, cleanup) => {
    if (!el) return;
    const overflowAnchor = el.style.overflowAnchor;
    el.style.overflowAnchor = following.value ? 'none' : 'auto';
    let touchY;
    const wheel = event => { if (event.deltaY < -0.5 && !nestedScroll(event.target, event.deltaY, event.deltaX)) pause(); };
    const touchStart = event => { touchY = event.touches[0]?.clientY; };
    const touchMove = event => { const y = event.touches[0]?.clientY; if (y - touchY > 2 && !nestedScroll(event.target, -1)) pause(); touchY = y; };
    const key = event => {
      if (event.target.closest?.('input, textarea, [contenteditable="true"]')) return;
      if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) pause();
    };
    const selection = () => { if (selected()) pause(); };
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => writeBottom());
    const observed = new Set();
    const observeChildren = () => {
      const children = new Set(el.children);
      for (const child of observed) if (!children.has(child)) { resize?.unobserve(child); observed.delete(child); }
      for (const child of children) if (!observed.has(child)) { resize?.observe(child); observed.add(child); }
    };
    resize?.observe(el); observeChildren();
    const changes = new MutationObserver(() => { observeChildren(); schedule(); });
    changes.observe(el, { childList: true, subtree: true, characterData: true });
    el.addEventListener('wheel', wheel, { passive: true });
    el.addEventListener('touchstart', touchStart, { passive: true });
    el.addEventListener('touchmove', touchMove, { passive: true });
    el.addEventListener('keydown', key);
    document.addEventListener('selectionchange', selection);
    schedule();
    cleanup(() => {
      el.style.overflowAnchor = overflowAnchor;
      resize?.disconnect(); changes.disconnect();
      el.removeEventListener('wheel', wheel); el.removeEventListener('touchstart', touchStart); el.removeEventListener('touchmove', touchMove); el.removeEventListener('keydown', key);
      document.removeEventListener('selectionchange', selection);
    });
  }, { flush: 'post' });
  watch(following, value => { if (logEl.value) logEl.value.style.overflowAnchor = value ? 'none' : 'auto'; }, { flush: 'sync' });

  watch(() => log.value, (rows, previous = []) => {
    const users = new Set(previous.filter(row => row.role === 'user').map(row => row.id));
    if (rows.some(row => row.role === 'user' && !users.has(row.id))) { scrollToLatest(); return; }
    if (!following.value) hasUnseen.value = true;
    schedule();
  }, { flush: 'post' });
  if (extras.length) watch(() => extras.map(extra => extra.value), schedule, { flush: 'post' });
  onScopeDispose(() => { if (frame) cancelAnimationFrame(frame); });
  return { logEl, following, hasUnseen, scrollToLatest, onScroll };
}
