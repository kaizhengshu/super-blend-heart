<script setup>
import { computed, nextTick, reactive, ref } from "vue";
import { ElMessageBox } from "element-plus";
import { personalApi } from "./api.js";
import { formatTime, statusLabels, toLocalInput } from "./format.js";

const props = defineProps({ state: { type: Object, required: true }, busy: String, act: { type: Function, required: true } });
const editing = ref(false);
const editingId = ref("");
const filter = ref("active");
const form = reactive({ title: "", kind: "reminder", instruction: "", dueAt: "", repeat: "none" });
const error = ref("");
const titleInput = ref(null);
const items = computed(() => [...props.state.commitments].filter((item) => filter.value === "all" || item.status === filter.value).sort((a, b) => a.dueAt.localeCompare(b.dueAt)));

function edit(item, kind) {
  editingId.value = item?.id || "";
  Object.assign(form, { title: item?.title || "", kind: item?.kind || (kind === "research" ? "research" : "reminder"), instruction: item?.instruction || "", dueAt: toLocalInput(item?.dueAt), repeat: item?.repeat || "none" });
  error.value = "";
  editing.value = true;
  nextTick(() => titleInput.value?.focus());
}
async function save() {
  error.value = "";
  const date = new Date(form.dueAt);
  if (!form.title.trim() || !Number.isFinite(date.getTime())) { error.value = "请填写事项和有效的时间。"; return; }
  const result = await props.act("commitment-save", () => personalApi.saveCommitment({ ...form, title: form.title.trim(), instruction: form.instruction.trim(), dueAt: date.toISOString() }, editingId.value), editingId.value ? "委托已更新" : "这件事已交给融融");
  if (result) editing.value = false;
}
async function remove(item) {
  try { await ElMessageBox.confirm(`移除「${item.title}」？之后不会再执行，已有回报仍会保留。`, "移除委托", { confirmButtonText: "移除", cancelButtonText: "保留", type: "warning" }); } catch { return; }
  await props.act(`delete-${item.id}`, () => personalApi.deleteCommitment(item.id), "委托已移除");
}
defineExpose({ create: kind => edit(null, kind) });
</script>

<template>
  <div class="personal-panel">
    <div class="personal-panel-heading"><div><h2>你交给我的事</h2><p>小事有提醒，大事慢慢整理。</p></div><button type="button" class="personal-button secondary small" :disabled="!!busy" @click="edit()">＋ 新增</button></div>
    <form v-if="editing" class="personal-form personal-form-box" @submit.prevent="save">
      <div class="personal-form-heading"><h3>{{ editingId ? '调整这件事' : '交给融融' }}</h3><button type="button" class="personal-link muted" @click="editing = false">收起</button></div>
      <label>要我做什么<input ref="titleInput" v-model="form.title" required maxlength="160" placeholder="例如：周五复盘这一周" /></label>
      <label>这是一件<select v-model="form.kind"><option value="reminder">到点提醒的事</option><option value="research">需要整理 / 分析的委托</option></select></label>
      <label v-if="form.kind === 'research'">背景和期望结果<textarea v-model="form.instruction" rows="4" maxlength="6000" placeholder="告诉融融背景、可参考的信息，以及你希望拿到什么。" /></label>
      <label>什么时候开始<input v-model="form.dueAt" type="datetime-local" required /><small>按此设备时间填写；整理委托会在充裕时段执行。</small></label>
      <label>重复频率<select v-model="form.repeat"><option value="none">仅这一次</option><option value="daily">每天</option><option value="weekly">每周</option></select></label>
      <p v-if="error" class="personal-error" role="alert">{{ error }}</p>
      <button type="submit" class="personal-button" :disabled="!!busy">{{ busy === 'commitment-save' ? '记录中…' : '交给融融' }}</button>
    </form>
    <div class="personal-segments" aria-label="委托筛选"><button v-for="option in [{ value: 'active', text: '进行中' }, { value: 'paused', text: '已暂停' }, { value: 'done', text: '已完成' }, { value: 'all', text: '全部' }]" :key="option.value" type="button" :class="{ selected: filter === option.value }" :aria-pressed="filter === option.value" @click="filter = option.value">{{ option.text }}</button></div>
    <div v-if="!items.length" class="personal-empty"><span class="personal-empty-mark" aria-hidden="true">↗</span><h3>{{ filter === 'active' ? '腾出一点心力给自己' : '这里还没有事项' }}</h3><p>记下一个提醒，或把想整理的事情交给融融。每一件事都会留下真实回报。</p><button v-if="!editing" type="button" class="personal-button secondary" @click="edit()">写下第一件事</button></div>
    <article v-for="item in items" :key="item.id" class="personal-commitment">
      <div class="personal-message-meta"><span>{{ item.kind === 'reminder' ? '到点提醒' : '整理委托' }} · {{ { none: '一次性', daily: '每天', weekly: '每周' }[item.repeat] }}</span><span :class="['personal-status', item.status]">{{ statusLabels[item.status] }}</span></div>
      <h3>{{ item.title }}</h3><p v-if="item.instruction" class="personal-commitment-instruction">{{ item.instruction }}</p>
      <p class="personal-meta">{{ item.status === 'done' ? '原定时间' : '下次开始' }} {{ formatTime(item.dueAt, state.settings.timeZone) }}</p>
      <p v-if="item.lastError" class="personal-inline-notice">{{ item.lastError }}<span v-if="item.nextRetryAt"> · 下次尝试 {{ formatTime(item.nextRetryAt, state.settings.timeZone) }}</span></p>
      <div class="personal-row-actions"><button type="button" class="personal-link" :disabled="!!busy" @click="edit(item)">编辑</button><button v-if="item.status !== 'done'" type="button" class="personal-link" :disabled="!!busy" @click="act(`status-${item.id}`, () => personalApi.saveCommitment({ status: item.status === 'paused' ? 'active' : 'paused' }, item.id), item.status === 'paused' ? '已恢复' : '已暂停')">{{ item.status === 'paused' ? '恢复' : '暂停' }}</button><button v-if="item.status === 'active'" type="button" class="personal-link" :disabled="!!busy" @click="act(`done-${item.id}`, () => personalApi.saveCommitment({ status: 'done' }, item.id), '已标记完成')">完成</button><button type="button" class="personal-link muted" :disabled="!!busy" @click="remove(item)">移除</button></div>
    </article>
    <p class="personal-panel-note">提醒会在全天检查。整理委托在充裕时段使用模型；服务运行时才能持续处理，离线期间到期的事项恢复后补查。</p>
  </div>
</template>
