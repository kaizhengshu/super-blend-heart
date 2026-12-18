<script setup>
import { reactive } from "vue";
import { ElMessageBox } from "element-plus";
import { personalApi } from "./api.js";
import { formatTime } from "./format.js";
import AppearancePicker from "./AppearancePicker.vue";
import { petVisible, resetPet } from "./floatingPet.js";

const props = defineProps({ state: { type: Object, required: true }, busy: String, act: { type: Function, required: true } });
const form = reactive({ ...props.state.settings });

async function save() {
  await props.act("settings-save", () => personalApi.settings({ ...form, maxModelRunsPerDay: Number(form.maxModelRunsPerDay) }), "陪伴节奏已更新");
}
async function exportData() {
  await props.act("export", async () => {
    const data = await personalApi.export();
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `rongrong-personal-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, "个人数据已导出到下载文件");
}
async function erase() {
  try {
    await ElMessageBox.prompt("将清空个人资料、记忆、委托和消息，并暂停主动陪伴。聊天记录可在对话区单独清空。输入「清空」继续。", "清空个人空间", { confirmButtonText: "清空个人空间", cancelButtonText: "保留", inputPattern: /^清空$/, inputErrorMessage: "请输入「清空」", type: "warning" });
  } catch { return; }
  const result = await props.act("erase", () => personalApi.erase(), "个人空间已清空，主动陪伴已暂停");
  if (result) Object.assign(form, props.state.settings);
}
</script>

<template>
  <div class="personal-panel">
    <div class="personal-panel-heading"><div><h2>融融设置</h2><p>模样、陪伴节奏和个人数据，都在这里。</p></div></div>
    <section class="personal-floating-settings" aria-label="悬浮形象设置">
      <label class="personal-toggle-row"><span><strong>显示融融悬浮形象</strong><small>隐藏后，可随时回到融融设置重新开启。更改立即生效。</small></span><input v-model="petVisible" type="checkbox" role="switch" /></label>
      <button type="button" class="personal-link" @click="resetPet">恢复默认位置</button>
    </section>
    <details class="personal-appearance-details" open><summary>形象与动画 <span>选择后立即保存</span></summary><AppearancePicker /></details>
    <h3 class="personal-settings-heading">陪伴节奏</h3>
    <form class="personal-form personal-rhythm-form" @submit.prevent="save">
      <label class="personal-toggle-row"><span><strong>主动陪伴</strong><small>检查提醒、处理委托；暂停后仍可随时聊天。</small></span><input v-model="form.enabled" type="checkbox" role="switch" /></label>
      <label class="personal-toggle-row"><span><strong>每日整理与回顾</strong><small>有真实记录可整理时，留下早晚简报。</small></span><input v-model="form.proactive" type="checkbox" role="switch" /></label>
      <fieldset><legend>充裕时段</legend><p>把需要模型的整理和委托放在这段时间。</p><div class="personal-time-range"><label>开始<input v-model="form.nightStart" type="time" required /></label><span>至</span><label>结束<input v-model="form.nightEnd" type="time" required /></label></div><small>支持跨天，默认 18:00 — 次日 09:00。</small></fieldset>
      <fieldset><legend>每天的小约定</legend><div class="personal-time-range"><label>晨间简报<input v-model="form.morningTime" type="time" required /></label><label>晚间回顾<input v-model="form.eveningTime" type="time" required /></label></div><small>设置在充裕时段内，融融会更及时地整理。</small></fieldset>
      <fieldset><legend>免打扰</legend><p>提醒延后送达，后台整理安静留存。</p><div class="personal-time-range"><label>开始<input v-model="form.quietStart" type="time" required /></label><span>至</span><label>结束<input v-model="form.quietEnd" type="time" required /></label></div></fieldset>
      <label>时区<input v-model="form.timeZone" readonly aria-label="时区：北京时间" /><small>当前使用北京时间计算陪伴节奏。</small></label>
      <label>每日后台模型调用上限<input v-model="form.maxModelRunsPerDay" type="number" min="1" max="24" required /><small>1—24 次，失败尝试也计入；日常聊天另计。</small></label>
      <button class="personal-button" type="submit" :disabled="!!busy">{{ busy === 'settings-save' ? '保存中…' : '保存我的节奏' }}</button>
    </form>
    <section class="personal-runtime-detail"><h3>陪伴状态</h3><p>上次完成 <span>{{ formatTime(state.runtime.lastSuccessAt, state.settings.timeZone) }}</span></p><p>运行方式 <span>本机服务持续检查</span></p><p class="personal-panel-note">关闭页面不影响后台检查；电脑休眠或控制台服务关闭时暂停。模型服务离线会保留事项，恢复后重试。</p></section>
    <section class="personal-data-tools"><h3>你的数据，由你保管</h3><p>导出个人资料、记忆、委托和消息，留一份自己的副本。</p><div class="personal-row-actions"><button type="button" class="personal-button secondary small" :disabled="!!busy" @click="exportData">导出个人数据</button><button type="button" class="personal-link danger" :disabled="!!busy" @click="erase">清空个人空间</button></div></section>
  </div>
</template>

<style scoped>
.personal-floating-settings { padding-bottom: 22px; margin-bottom: 22px; border-bottom: 1px solid #e2e9e3; }
.personal-floating-settings > button { margin-top: 12px; }
.personal-appearance-details { padding-bottom: 22px; margin-bottom: 22px; border-bottom: 1px solid #e2e9e3; }
.personal-appearance-details > summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; color: #29463a; font-size: 13px; font-weight: 600; cursor: pointer; list-style: none; }
.personal-appearance-details > summary::-webkit-details-marker { display: none; }
.personal-appearance-details > summary::after { content: '⌄'; }
.personal-appearance-details:not([open]) > summary { margin-bottom: 0; }
.personal-appearance-details:not([open]) > summary::after { content: '›'; }
.personal-appearance-details > summary span { margin-left: auto; color: #697c6d; font-size: 11px; font-weight: 400; }
.personal-settings-heading { margin-bottom: 16px !important; font-size: 14px; font-weight: 600; }
</style>
