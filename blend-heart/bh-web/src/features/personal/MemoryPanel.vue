<script setup>
import { computed, nextTick, reactive, ref } from "vue";
import { ElMessageBox } from "element-plus";
import { personalApi } from "./api.js";

const props = defineProps({ state: { type: Object, required: true }, busy: String, act: { type: Function, required: true } });
const editingProfile = ref(false);
const profile = reactive({ ...props.state.profile });
const editing = ref(false);
const memoryInput = ref(null);
const editingId = ref("");
const form = reactive({ text: "", category: "preference" });
const search = ref("");
const categories = { preference: "偏好", fact: "关于你", goal: "想做的事" };
const items = computed(() => props.state.memories.filter((item) => !search.value || item.text.toLowerCase().includes(search.value.toLowerCase())));

function edit(item) {
  editingId.value = item?.id || "";
  Object.assign(form, { text: item?.text || "", category: item?.category || "preference" });
  editing.value = true;
  nextTick(() => memoryInput.value?.focus());
}
async function save() {
  const text = form.text.trim();
  if (!text) return;
  const result = await props.act("memory-save", () => personalApi.saveMemory({ text, category: form.category }, editingId.value), "融融记住了");
  if (result) editing.value = false;
}
async function saveProfile() {
  const result = await props.act("profile-save", () => personalApi.profile({ name: profile.name.trim(), bio: profile.bio.trim() }), "已经更了解你一点了");
  if (result) editingProfile.value = false;
}
async function remove(item) {
  try { await ElMessageBox.confirm("忘记这条记忆？之后的对话不再主动引用它，已有聊天内容仍保留。", "忘记一件事", { confirmButtonText: "忘记", cancelButtonText: "保留", type: "warning" }); } catch { return; }
  await props.act(`forget-${item.id}`, () => personalApi.deleteMemory(item.id), "已经忘记这条记忆");
}
defineExpose({ create: () => edit() });
</script>

<template>
  <div class="personal-panel">
    <div class="personal-panel-heading"><div><h2>一点点认识你</h2><p>记住的每一件事，都由你做主。</p></div><button type="button" class="personal-button secondary small" :disabled="!!busy" @click="edit()">＋ 记一条</button></div>
    <section class="personal-profile">
      <div class="personal-form-heading"><h3>{{ state.profile.name ? `关于 ${state.profile.name}` : '从怎么称呼你开始' }}</h3><button type="button" class="personal-link" @click="profile.name = state.profile.name; profile.bio = state.profile.bio; editingProfile = !editingProfile">{{ editingProfile ? '收起' : '编辑' }}</button></div>
      <p v-if="!editingProfile">{{ state.profile.bio || '你喜欢的称呼、最近的生活状态，都可以告诉融融。' }}</p>
      <form v-if="editingProfile" class="personal-form" @submit.prevent="saveProfile"><label>怎么称呼你<input v-model="profile.name" maxlength="40" placeholder="你喜欢的称呼" autocomplete="nickname" /></label><label>现在的你<textarea v-model="profile.bio" maxlength="2000" rows="3" placeholder="最近在忙什么，或者有哪些想让融融知道的事。" /></label><button type="submit" class="personal-button small" :disabled="!!busy">{{ busy === 'profile-save' ? '保存中…' : '保存' }}</button></form>
    </section>
    <form v-if="editing" class="personal-form personal-form-box" @submit.prevent="save"><div class="personal-form-heading"><h3>{{ editingId ? '更新记忆' : '让融融记住' }}</h3><button type="button" class="personal-link muted" @click="editing = false">收起</button></div><label>这件事属于<select v-model="form.category"><option v-for="(label, value) in categories" :key="value" :value="value">{{ label }}</option></select></label><label>想让融融记住什么<textarea ref="memoryInput" v-model="form.text" required maxlength="2000" rows="3" placeholder="例如：我喜欢先看结论，周末想留时间给家人。" /></label><button type="submit" class="personal-button" :disabled="!!busy || !form.text.trim()">{{ busy === 'memory-save' ? '记住中…' : '记住这件事' }}</button></form>
    <div class="personal-list-heading"><h3>记忆 <span>{{ state.memories.length }}</span></h3><input v-if="state.memories.length" v-model="search" class="personal-search" type="search" aria-label="搜索记忆" placeholder="找一条记忆" /></div>
    <div v-if="!items.length" class="personal-empty"><span class="personal-empty-mark" aria-hidden="true">✳</span><h3>{{ search ? '没有找到这条记忆' : '让每次相遇，都更熟悉一点' }}</h3><p>{{ search ? '换个关键词试试。' : '习惯、偏好、在意的人和目标。只记你愿意留下的事，随时可以修改或忘记。' }}</p></div>
    <article v-for="item in items" :key="item.id" class="personal-memory"><span class="personal-memory-category">{{ categories[item.category] || '关于你' }}</span><p>{{ item.text }}</p><div class="personal-row-actions"><button type="button" class="personal-link" :disabled="!!busy" @click="edit(item)">修改</button><button type="button" class="personal-link muted" :disabled="!!busy" @click="remove(item)">忘记</button></div></article>
    <p class="personal-panel-note">个人空间保存在本机。聊天和整理时，相关资料会发送给已配置的模型；忘记记忆不会清除已有聊天或上游会话。</p>
  </div>
</template>
