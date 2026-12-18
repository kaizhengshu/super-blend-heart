<script setup>
import { computed, nextTick, ref } from "vue";
import { useRouter } from "vue-router";
import ChatMarkdown from "../ChatMarkdown.vue";
import RongrongPet from "../RongrongPet.vue";
import { toolboxApi } from "./api.js";

const emit = defineEmits(["form"]);
const router = useRouter();
const dialog = ref(null);
const resultPanel = ref(null);
const resultText = ref(null);
const tools = ref([]);
const loading = ref(false);
const busy = ref("");
const selected = ref(null);
const result = ref(null);
const error = ref("");
const copyNotice = ref("");
const search = ref("");
let revision = 0;
const filtered = computed(() => tools.value.filter(tool => `${tool.title} ${tool.description}`.includes(search.value.trim())));
const resultTime = computed(() => result.value?.generatedAt ? new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Shanghai" }).format(new Date(result.value.generatedAt)) : "");
const safeActions = computed(() => (result.value?.actions || []).filter(action => typeof action.path === "string" && /^\/(?!\/)/.test(action.path)));

async function loadTools() {
  loading.value = true;
  error.value = "";
  try { tools.value = await toolboxApi.list(); }
  catch (cause) { error.value = cause.message; }
  finally { loading.value = false; }
}
async function open(id) {
  const current = ++revision;
  if (!dialog.value.open) dialog.value.showModal();
  search.value = "";
  if (!tools.value.length) await loadTools();
  if (current !== revision) return;
  if (id && dialog.value.open) {
    const tool = tools.value.find(item => item.id === id);
    if (tool) await invoke(tool);
  }
}
function invalidate() { revision++; busy.value = ""; selected.value = null; result.value = null; error.value = ""; copyNotice.value = ""; }
function close() { invalidate(); dialog.value.close(); }
function closed() { if (!dialog.value.open) invalidate(); }
async function invoke(tool) {
  if (busy.value) return;
  if (tool.kind === "form") {
    close();
    emit("form", tool.form);
    return;
  }
  selected.value = tool;
  result.value = null;
  error.value = "";
  copyNotice.value = "";
  busy.value = tool.id;
  const current = ++revision;
  await nextTick();
  resultPanel.value?.scrollIntoView({ block: "nearest" });
  try {
    const data = await toolboxApi.run(tool.id);
    if (current === revision) result.value = data;
  } catch (cause) {
    if (current === revision) error.value = cause.message;
  } finally {
    if (current === revision) busy.value = "";
  }
}
async function copyResult() {
  try { await navigator.clipboard.writeText(resultText.value.innerText); copyNotice.value = "已复制，可以直接粘贴使用"; }
  catch { copyNotice.value = "暂时无法复制，可以选中下方内容后复制"; }
}
async function go(path) { close(); await router.push(path); }
defineExpose({ open });
</script>

<template>
  <dialog ref="dialog" class="toolbox-dialog" aria-labelledby="toolbox-title" @close="closed" @click="event => { if (event.target === dialog) close(); }">
    <header class="toolbox-head">
      <RongrongPet appearance="toolbox" :size="56" :state="busy || loading ? 'working' : 'idle'" class="toolbox-head-pet" />
      <div><h2 id="toolbox-title">融融的宝箱</h2><p>常用操作，随手取用</p></div>
      <button class="toolbox-close" type="button" aria-label="关闭宝箱" autofocus @click="close">×</button>
    </header>
    <div class="toolbox-body">
      <section class="toolbox-tools" aria-label="宝箱工具">
        <input v-model="search" class="toolbox-search" type="search" aria-label="查找宝箱工具" placeholder="找一个工具…" />
        <p v-if="loading" class="toolbox-notice" role="status">正在打开宝箱…</p>
        <div v-else class="toolbox-grid">
          <button v-for="tool in filtered" :key="tool.id" type="button" :class="['toolbox-tool', { selected: selected?.id === tool.id }]" :disabled="!!busy" @click="invoke(tool)">
            <strong>{{ tool.title }}<span aria-hidden="true">{{ tool.kind === 'form' ? '＋' : '›' }}</span></strong>
            <span>{{ tool.description }}</span>
          </button>
        </div>
        <p v-if="!loading && !filtered.length && !error" class="toolbox-notice">没有找到这个工具，换个词试试。</p>
      </section>
      <section ref="resultPanel" class="toolbox-result" aria-label="工具结果" :aria-busy="!!busy">
        <div v-if="!selected && !error" class="toolbox-welcome">
          <RongrongPet appearance="toolbox" :size="148" state="idle" class="toolbox-welcome-pet" />
          <h3>少一点来回，多做成一件事</h3>
          <p>看重点、找成果、做整理，<br />也可以随手记下一个提醒。</p>
        </div>
        <template v-if="selected">
          <div class="toolbox-result-head"><h3>{{ selected.title }}</h3><button v-if="result && !busy" type="button" class="toolbox-text-button" @click="invoke(selected)">刷新</button></div>
          <div v-if="busy" class="toolbox-loading" role="status"><span /><span /><span /><p>正在整理真实记录…</p></div>
        </template>
        <div v-if="error" class="toolbox-error" role="alert"><p>{{ error }}</p><button class="toolbox-text-button" type="button" :disabled="!!busy" @click="selected ? invoke(selected) : loadTools()">再试一次</button></div>
        <template v-if="result">
          <p class="toolbox-result-time">{{ resultTime }} 更新 · 北京时间</p>
          <div ref="resultText"><ChatMarkdown :text="result.body" class="toolbox-markdown" /></div>
          <div class="toolbox-result-actions"><button class="toolbox-copy" type="button" @click="copyResult">复制内容</button><button v-for="action in safeActions" :key="action.path" type="button" class="toolbox-text-button" @click="go(action.path)">{{ action.label }} ↗</button></div>
          <p v-if="copyNotice" class="toolbox-notice" role="status">{{ copyNotice }}</p>
        </template>
      </section>
    </div>
  </dialog>
</template>

<style scoped>
.toolbox-dialog { width: min(800px, calc(100% - 32px)); max-height: calc(100dvh - 40px); padding: 0; border: 1px solid var(--bh-line); border-radius: 20px; background: var(--bh-paper); color: var(--bh-ink); font-family: "Microsoft YaHei UI", "PingFang SC", system-ui, sans-serif; box-shadow: 0 24px 80px #172b2533; overflow: hidden; }
.toolbox-dialog[open] { display: flex; flex-direction: column; }
.toolbox-dialog::backdrop { background: #172b2566; }
.toolbox-dialog *, .toolbox-dialog *::before { box-sizing: border-box; }
.toolbox-dialog button, .toolbox-dialog input { font: inherit; }
.toolbox-dialog button { cursor: pointer; }
.toolbox-dialog button:disabled { opacity: .55; cursor: wait; }
.toolbox-dialog button:focus-visible, .toolbox-search:focus-visible { outline: 2px solid var(--bh-primary); outline-offset: 3px; }
.toolbox-head { display: flex; align-items: center; gap: 12px; padding: 19px 24px; border-bottom: 1px solid var(--bh-line); flex: none; background: #fff; }
.toolbox-head h2 { margin: 0; font-size: 20px; line-height: 1.5; font-weight: 650; }
.toolbox-head p { margin: 3px 0 0; font-size: 12px; color: #65766c; }
.toolbox-close { width: 32px; height: 32px; margin-left: auto; padding: 0; border: 0; border-radius: 7px; background: #f1f5ef; color: #53685c; font-size: 24px !important; line-height: 1; }
.toolbox-body { display: grid; grid-template-columns: 300px minmax(0, 1fr); min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.toolbox-tools { padding: 20px; border-right: 1px solid var(--bh-line); background: #f6f8f2; }
.toolbox-search { width: 100%; min-width: 0; padding: 9px 12px; margin-bottom: 14px; border: 1px solid #d7e1d6; border-radius: 9px; background: #fff; color: var(--bh-ink); font-size: 13px !important; }
.toolbox-grid { display: grid; grid-template-columns: 1fr; gap: 7px; }
.toolbox-tool { display: block; width: 100%; padding: 11px 12px; border: 1px solid transparent; border-radius: 10px; color: var(--bh-ink); background: transparent; text-align: left; }
.toolbox-tool:hover:not(:disabled), .toolbox-tool.selected { border-color: #d0dfd0; background: #fff; }
.toolbox-tool strong { display: flex; justify-content: space-between; gap: 8px; font-size: 13px; font-weight: 600; }
.toolbox-tool strong span { color: #53866d; }
.toolbox-tool > span { display: block; margin-top: 5px; font-size: 11px; color: #607267; line-height: 1.6; }
.toolbox-result { min-width: 0; padding: 26px; overflow-wrap: anywhere; }
.toolbox-welcome { min-height: 360px; height: 100%; display: flex; align-items: center; justify-content: center; flex-direction: column; text-align: center; }
.toolbox-welcome-pet { margin-bottom: 16px; }
.toolbox-welcome h3 { margin: 0 0 12px; font-size: 17px; font-weight: 600; }
.toolbox-welcome p { margin: 0; font-size: 13px; line-height: 1.9; color: #65766c; }
.toolbox-result-head { display: flex; align-items: center; justify-content: space-between; gap: 14px; }
.toolbox-result-head h3 { margin: 0; font-size: 18px; }
.toolbox-result-time { color: #65766c; font-size: 11px; margin: 9px 0 24px; }
.toolbox-text-button { padding: 3px 0; border: 0; color: #246e5e; background: transparent; font-size: 12px !important; }
.toolbox-text-button:hover { text-decoration: underline; text-underline-offset: 3px; }
.toolbox-markdown { font-size: 13px; }
.toolbox-result-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-top: 25px; padding-top: 16px; border-top: 1px solid var(--bh-line); }
.toolbox-copy { padding: 7px 13px; border: 1px solid var(--bh-primary); border-radius: 8px; color: #fff; background: var(--bh-primary); font-size: 12px !important; }
.toolbox-notice { margin: 12px 0; font-size: 12px; color: #607267; }
.toolbox-error { padding: 13px; margin: 16px 0; border-radius: 9px; color: #944c38; background: #fff0e8; font-size: 13px; }
.toolbox-error p { margin: 0 0 8px; }
.toolbox-loading { margin-top: 28px; font-size: 12px; color: #607267; }
.toolbox-loading span { display: block; height: 11px; margin: 12px 0; width: 90%; border-radius: 4px; background: #e5ece2; }
.toolbox-loading span:nth-child(2) { width: 65%; }
.toolbox-loading span:nth-child(3) { width: 78%; }
@media (max-width: 640px) {
  .toolbox-dialog { max-height: calc(100dvh - 24px); width: calc(100% - 24px); border-radius: 15px; }
  .toolbox-head { padding: 13px 16px; gap: 9px; }
  .toolbox-head-pet { width: 44px; height: 44px; }
  .toolbox-head h2 { font-size: 18px; }
  .toolbox-body { grid-template-columns: minmax(0, 1fr); }
  .toolbox-tools { padding: 15px; border-right: 0; border-bottom: 1px solid var(--bh-line); }
  .toolbox-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px; }
  .toolbox-tool { padding: 10px; background: #fff; border-color: var(--bh-line); }
  .toolbox-tool > span { font-size: 11px; }
  .toolbox-result { padding: 22px; }
  .toolbox-welcome { min-height: 240px; }
  .toolbox-welcome-pet { width: 96px; height: 96px; }
}
</style>
