<script setup>
import { computed, nextTick, onUnmounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { appearanceCatalog, useRongrongAppearance } from "./appearance.js";
import { openPersonalPanel } from "./navigation.js";

const props = defineProps({ toolbox: Boolean, floating: Boolean });
const emit = defineEmits(["toolbox", "hide"]);
const router = useRouter();
const { selected, animated, select, setAnimated } = useRongrongAppearance();
const panel = ref(null);
const visible = ref(false);
const ready = ref(false);
const skins = ref(false);
const error = ref("");
const position = ref({ left: 8, top: 8 });
const style = computed(() => ({ left: `${position.value.left}px`, top: `${position.value.top}px`, visibility: ready.value ? "visible" : "hidden" }));
const identity = Symbol("rongrong-menu");
let anchor;
let origin;
let revision = 0;

function buttons() { return [...(panel.value?.querySelectorAll('[role^="menuitem"]') || [])]; }
function close(restoreFocus = false) {
  revision++;
  visible.value = false;
  window.removeEventListener("pointerdown", outside, true);
  window.removeEventListener("keydown", keyboard, true);
  window.removeEventListener("resize", viewportChanged);
  window.removeEventListener("scroll", viewportChanged, true);
  window.removeEventListener("rongrong-menu-open", anotherMenu);
  if (restoreFocus && origin?.isConnected) origin.focus();
}
function outside(event) { if (!panel.value?.contains(event.target)) close(); }
function viewportChanged(event) { if (!panel.value?.contains(event.target)) close(); }
function anotherMenu(event) { if (event.detail !== identity) close(); }
function keyboard(event) {
  if (!visible.value) return;
  if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); return; }
  if (event.key === "Tab") { close(true); return; }
  if (event.key === "ArrowLeft" && skins.value) { event.preventDefault(); void showSkins(false); return; }
  if (event.key === "ArrowRight" && !skins.value && buttons()[0] === document.activeElement) { event.preventDefault(); void showSkins(true); return; }
  const list = buttons();
  const index = list.indexOf(document.activeElement);
  let target;
  if (event.key === "ArrowDown") target = (index + 1) % list.length;
  else if (event.key === "ArrowUp") target = (index - 1 + list.length) % list.length;
  else if (event.key === "Home") target = 0;
  else if (event.key === "End") target = list.length - 1;
  if (target !== undefined && list.length) { event.preventDefault(); list[target].focus(); }
}
async function place(current) {
  await nextTick();
  if (!visible.value || current !== revision || !panel.value) return;
  const bounds = panel.value.getBoundingClientRect();
  position.value = {
    left: Math.max(8, Math.min(anchor.x, window.innerWidth - bounds.width - 8)),
    top: Math.max(8, Math.min(anchor.y, window.innerHeight - bounds.height - 8)),
  };
  ready.value = true;
  await nextTick();
  if (current === revision) buttons()[0]?.focus();
}
function open(event, element) {
  event?.preventDefault();
  event?.stopPropagation();
  close();
  origin = element || event?.currentTarget || document.activeElement;
  const bounds = origin?.getBoundingClientRect();
  const fromPointer = event?.type === "contextmenu" && (event.clientX || event.clientY);
  anchor = { x: fromPointer ? event.clientX : bounds?.left || 8, y: fromPointer ? event.clientY : bounds?.bottom || 8 };
  window.dispatchEvent(new CustomEvent("rongrong-menu-open", { detail: identity }));
  skins.value = false; error.value = ""; ready.value = false;
  visible.value = true;
  window.addEventListener("pointerdown", outside, true);
  window.addEventListener("keydown", keyboard, true);
  window.addEventListener("resize", viewportChanged);
  window.addEventListener("scroll", viewportChanged, true);
  window.addEventListener("rongrong-menu-open", anotherMenu);
  void place(++revision);
}
async function showSkins(value) {
  skins.value = value; error.value = "";
  await place(++revision);
}
async function choose(id) {
  try { await select(id); close(true); } catch (cause) { error.value = cause.message; void place(++revision); }
}
async function toggleAnimation() {
  try { await setAnimated(!animated.value); error.value = ""; } catch (cause) { error.value = cause.message; void place(++revision); }
}
function openToolbox() { close(true); emit("toolbox"); }
function settings() { close(); void openPersonalPanel(router, "settings"); }
watch(() => router.currentRoute.value.fullPath, () => close());
onUnmounted(() => close());
defineExpose({ open, close });
</script>

<template>
  <Teleport to="body">
    <div v-if="visible" ref="panel" class="pet-context-menu" :style="style" role="menu" aria-label="融融常用设置" @contextmenu.prevent @click.stop>
      <p class="pet-menu-caption">融融 · {{ selected.name }}</p>
      <template v-if="skins">
        <button type="button" role="menuitem" @click="showSkins(false)">‹ 返回常用设置</button>
        <button v-for="item in appearanceCatalog" :key="item.id" type="button" role="menuitemradio" :aria-checked="selected.id === item.id" @click="choose(item.id)"><span>{{ item.name }}</span><span aria-hidden="true">{{ selected.id === item.id ? '✓' : '' }}</span></button>
      </template>
      <template v-else>
        <button type="button" role="menuitem" aria-haspopup="menu" @click="showSkins(true)"><span>换形象</span><span aria-hidden="true">›</span></button>
        <button type="button" role="menuitemcheckbox" :aria-checked="animated" @click="toggleAnimation"><span>形象动画</span><span class="pet-menu-value">{{ animated ? '开启' : '关闭' }}</span></button>
        <button v-if="toolbox" type="button" role="menuitem" @click="openToolbox">打开融融宝箱</button>
        <hr />
        <button type="button" role="menuitem" @click="settings">完整设置…</button>
        <button v-if="floating" type="button" role="menuitem" @click="close(); emit('hide')">隐藏悬浮形象</button>
      </template>
      <p v-if="error" class="pet-menu-error" role="alert">{{ error }}</p>
    </div>
  </Teleport>
</template>

<style scoped>
.pet-context-menu { position: fixed; z-index: 5000; width: min(240px, calc(100vw - 16px)); max-height: calc(100dvh - 16px); overflow-y: auto; box-sizing: border-box; border: 1px solid #dbe5dc; border-radius: 13px; padding: 7px; background: var(--bh-paper); color: #293f36; box-shadow: 0 12px 36px #203b3529; font: 13px/1.5 "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif; }
.pet-menu-caption { margin: 5px 9px 8px; color: #687b6f; font-size: 11px; }
.pet-context-menu button { display: flex; align-items: center; justify-content: space-between; gap: 14px; width: 100%; min-height: 37px; padding: 8px 10px; border: 0; border-radius: 7px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.pet-context-menu button:hover, .pet-context-menu button:focus-visible { background: #edf4e9; outline: none; }
.pet-context-menu button:focus-visible { box-shadow: inset 0 0 0 2px #4e9478; }
.pet-context-menu button[aria-checked="true"] { color: #216d5d; }
.pet-menu-value { font-size: 11px; color: #687b6f; }
.pet-context-menu hr { margin: 6px 4px; border: 0; border-top: 1px solid #e3eade; }
.pet-menu-error { margin: 6px 9px; color: #9b4936; font-size: 12px; }
</style>
