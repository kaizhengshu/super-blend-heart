import { computed, onUnmounted, ref } from "vue";

const key = "bh.floating-pet.v1";
function read() {
  try {
    const data = JSON.parse(localStorage.getItem(key));
    return { visible: data?.visible !== false, position: data?.position };
  } catch {
    return { visible: true };
  }
}
const settings = ref(read());
function save(change) {
  settings.value = { ...settings.value, ...change };
  try { localStorage.setItem(key, JSON.stringify(settings.value)); } catch { /* session only */ }
}
window.addEventListener("storage", e => {
  if (e.key === key || e.key === null) settings.value = read();
});
export const petVisible = computed({
  get: () => settings.value.visible,
  set: visible => save({ visible }),
});
export const resetPet = () => save({ position: null });

export function useFloatingPet(open, width, height) {
  const viewport = () => ({ w: window.innerWidth, h: window.innerHeight });
  const screen = ref(viewport());
  const moving = ref(null);
  let drag, moved = false;
  const clamp = (n, max) => Math.max(12, Math.min(n, max - 12));
  const point = computed(() => {
    const { w, h } = screen.value;
    const p = moving.value || settings.value.position;
    const margin = w <= 640 ? 12 : 24;
    return {
      x: clamp(Number.isFinite(p?.x) ? p.x : w - 72 - margin, w - 72),
      y: clamp(Number.isFinite(p?.y) ? p.y : h - 72 - margin, h - 72),
    };
  });
  const position = computed(() => ({ left: point.value.x + "px", top: point.value.y + "px" }));
  const drawer = computed(() => {
    const { x, y } = point.value;
    const { w, h } = screen.value;
    const dw = Math.min(width.value, w - 24), dh = Math.min(height.value, h - 24);
    const left = clamp(x + 72 - dw, w - dw);
    const top = y >= dh + 20 ? y - dh - 8 : clamp(y + 80, h - dh);
    return { left: left + "px", top: top + "px", width: dw + "px", height: dh + "px" };
  });
  function start(e) {
    if (!e.isPrimary || e.button !== 0) return;
    moved = false;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, origin: point.value };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (drag?.id !== e.pointerId) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!moved && Math.hypot(dx, dy) < 5) return;
    moved = true;
    open.value = false;
    moving.value = { x: drag.origin.x + dx, y: drag.origin.y + dy };
  }
  function finish(e) {
    if (drag?.id !== e.pointerId) return;
    if (moved && e.type === "pointerup") save({ position: point.value });
    moving.value = drag = null;
  }
  function toggle(e) {
    if (!moved || e.detail === 0) open.value = !open.value;
    moved = false;
  }
  const resize = () => { screen.value = viewport(); };
  window.addEventListener("resize", resize);
  onUnmounted(() => window.removeEventListener("resize", resize));
  return { position, drawer, moving, start, move, finish, toggle };
}
