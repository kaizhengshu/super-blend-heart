<script setup>
import { computed, ref } from "vue";
import RongrongPet from "./RongrongPet.vue";
import { appearanceCatalog, useRongrongAppearance } from "./appearance.js";

const { state, selected, animated, error, select, setAnimated, clearError } = useRongrongAppearance();
const localError = ref("");
const notice = ref("");
const previewState = ref("idle");
const previewModes = [{ id: "idle", label: "陪伴" }, { id: "thinking", label: "思考" }, { id: "working", label: "工作" }, { id: "happy", label: "开心" }];
const displayedError = computed(() => localError.value || error.value);
async function choose(id) {
  localError.value = ""; notice.value = ""; clearError();
  try { await select(id); notice.value = `已经换成${selected.value.name}，所有融融都会一起换装。`; }
  catch (cause) { localError.value = cause.message; }
}
async function toggleAnimation(event) {
  localError.value = ""; notice.value = ""; clearError();
  try { await setAnimated(event.target.checked); }
  catch (cause) { event.target.checked = animated.value; localError.value = cause.message; }
}
</script>

<template>
  <div class="appearance-picker">
    <p class="appearance-intro">捧宝盒的小羊和熟悉的像素伙伴，选一个喜欢的融融。选择会立即保存到当前设备。</p>
    <div class="appearance-preview-modes" aria-label="预览形象动作"><span>预览动作</span><button v-for="mode in previewModes" :key="mode.id" type="button" :class="{ selected: previewState === mode.id }" :aria-pressed="previewState === mode.id" @click="previewState = mode.id">{{ mode.label }}</button></div>
    <div class="appearance-options" aria-label="选择融融形象">
      <button v-for="item in appearanceCatalog" :key="item.id" type="button" class="appearance-option" :class="{ selected: state.selectedId === item.id }" :aria-pressed="state.selectedId === item.id" @click="choose(item.id)">
        <span class="appearance-preview"><RongrongPet :appearance="item" :state="previewState" :size="90" /></span><strong>{{ item.name }}<span v-if="item.id === 'sheep-toolbox'" class="appearance-default">默认</span><span v-if="state.selectedId === item.id" class="appearance-selected-mark" aria-hidden="true">✓</span></strong><small>{{ item.description }}</small>
      </button>
    </div>
    <label class="appearance-animation"><span><strong>形象动画</strong><small>思考、工作和开心时，会有不同的小动作。</small></span><input type="checkbox" role="switch" :checked="animated" @change="toggleAnimation" /></label>
    <p class="appearance-motion-note">同时尊重系统的「减少动态效果」设置。</p>
    <p v-if="displayedError" class="appearance-error" role="alert">{{ displayedError }}</p>
    <p v-else-if="notice" class="appearance-notice" role="status">{{ notice }}</p>
    <p class="appearance-storage-note">更换形象不会改变聊天内容、个人记忆和正在处理的事情。</p>
  </div>
</template>

<style scoped>
.appearance-picker { color: #293f36; font-family: "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif; }
.appearance-picker * { box-sizing: border-box; }
.appearance-picker button,.appearance-picker input { font: inherit; }
.appearance-picker button { cursor: pointer; }
.appearance-picker button:focus-visible { outline: 2px solid #277969; outline-offset: 3px; }
.appearance-picker p { margin: 0; }
.appearance-intro { color: #788578; font-size: 12px; line-height: 1.8; margin-bottom: 18px !important; }
.appearance-options { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 12px; }
.appearance-preview-modes { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; margin-bottom: 15px; }
.appearance-preview-modes > span { color: #8c9886; font-size: 10px; margin-right: 5px; }
.appearance-preview-modes > button { border: 1px solid #e1e8dc; background: #fbfcf8; color: #7c8a72; border-radius: 7px; padding: 4px 12px; font-size: 10px; }
.appearance-preview-modes > button.selected { background: #eaf2e5; border-color: #b5cdb0; color: #277969; }
.appearance-option { min-width: 0; text-align: left; border: 1px solid #e0e7de; border-radius: 13px; background: #fbfcf8; padding: 13px 16px 15px; color: #293f36; position: relative; transition: border-color .15s, background .15s; }
.appearance-option:hover { border-color: #a2c3ab; background: #f4f8ef; }
.appearance-option.selected { border-color: #4e9478; box-shadow: inset 0 0 0 1px #4e9478; background: #f1f6ed; }
.appearance-preview { display: flex; justify-content: center; margin: 0 0 9px; height: 92px; align-items: center; }
.appearance-option > strong { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 550; }
.appearance-option > small { display: block; font-size: 10px; line-height: 1.8; margin-top: 5px; color: #85907e; }
.appearance-default { font-size: 9px; color: #92a08a; font-weight: 400; }
.appearance-selected-mark { margin-left: auto; color: #277969; }
.appearance-animation { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-top: 24px; }
.appearance-animation strong { display: block; font-size: 12px; font-weight: 550; }
.appearance-animation small { display: block; font-size: 10px; color: #86917f; margin-top: 6px; line-height: 1.7; }
.appearance-animation input { accent-color: #277969; width: 18px; height: 18px; cursor: pointer; }
.appearance-motion-note { color: #9ba493; font-size: 9px; margin-top: 9px !important; }
.appearance-error { border-radius: 8px; padding: 10px 13px; background: #faf0e8; color: #a16349; font-size: 11px; line-height: 1.8; margin-top: 18px !important; }
.appearance-notice { color: #277969; font-size: 11px; line-height: 1.8; margin-top: 18px !important; }
.appearance-storage-note { color: #9ba391; font-size: 9px; line-height: 1.8; margin-top: 18px !important; }
@media(max-width:500px) { .appearance-options { gap: 8px; } .appearance-option { padding: 11px 10px 13px; } .appearance-option > strong { font-size: 11px; gap: 5px; } .appearance-option > small { font-size: 9px; } }
@media(prefers-reduced-motion:reduce) { .appearance-option { transition: none; } }
</style>
