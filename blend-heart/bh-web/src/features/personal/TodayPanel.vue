<script setup>
import { computed, ref } from "vue";
import MarkdownBody from "../../components/MarkdownBody.vue";
import { personalApi } from "./api.js";
import { formatTime, kindLabels } from "./format.js";

const props = defineProps({ state: { type: Object, required: true }, busy: String, act: { type: Function, required: true }, checkNow: { type: Function, required: true } });
const emit = defineEmits(["commitment"]);
const onlyUnread = ref(false);
const items = computed(() => props.state.inbox.filter((item) => !onlyUnread.value || !item.readAt));
const active = computed(() => props.state.commitments.filter((item) => item.status === "active"));
const runtimeLabel = computed(() => ({ running: "正在处理一件事", blocked: "有事项等待恢复", paused: "主动陪伴已暂停", idle: "暂时没有正在执行的事项" })[props.state.runtime.status] || "陪伴就绪");
</script>

<template>
  <div class="personal-panel">
    <div class="personal-panel-heading"><div><h2>为你留在这里</h2><p>提醒、整理和每一天的回顾。</p></div><button type="button" class="personal-link" :disabled="!!busy" @click="checkNow">{{ busy === 'tick' ? '检查中…' : '检查一下' }}</button></div>
    <div class="personal-day-note">
      <span class="personal-overline">{{ state.policy.mode === 'night' ? '现在是充裕时段' : state.policy.mode === 'paused' ? '按你的节奏，先暂停' : '白天，轻轻陪着你' }}</span>
      <strong>{{ runtimeLabel }}</strong>
      <p v-if="state.policy.mode === 'night'">融融会在这段时间整理回顾、处理到期委托。{{ state.policy.quiet ? '免打扰中，结果安静留存。' : '' }}</p>
      <p v-else-if="state.policy.mode === 'paused'">你仍然可以聊天、记录。恢复主动陪伴后，再继续处理事项。</p>
      <p v-else>提醒全天生效；需要模型的整理与委托会留到 {{ state.settings.nightStart }} 之后。</p>
      <small v-if="state.runtime.lastTickAt">最近检查 {{ formatTime(state.runtime.lastTickAt, state.settings.timeZone) }}</small>
    </div>
    <div v-if="state.runtime.lastError" class="personal-inline-notice" role="status"><strong>有一件事暂时没完成</strong><p>{{ state.runtime.lastError }}</p><small v-if="state.runtime.nextRetryAt">下次尝试 {{ formatTime(state.runtime.nextRetryAt, state.settings.timeZone) }}</small></div>
    <div class="personal-list-heading"><h3>消息 <span>{{ state.inbox.length }}</span></h3><label class="personal-check"><input v-model="onlyUnread" type="checkbox" />只看未读</label></div>
    <div v-if="!items.length" class="personal-empty"><span class="personal-empty-mark" aria-hidden="true">☀</span><h3>{{ onlyUnread ? '未读消息都看过了' : '今天的故事，才刚开始' }}</h3><p>{{ onlyUnread ? '新的提醒和回报会在这里等你。' : '交给融融一个提醒或整理任务，之后的回报会出现在这里。' }}</p><button v-if="!onlyUnread" type="button" class="personal-button secondary" @click="emit('commitment')">交给融融一件事</button></div>
    <article v-for="item in items" :key="item.id" class="personal-message" :class="{ unread: !item.readAt }">
      <div class="personal-message-meta"><span>{{ kindLabels[item.kind] || '融融消息' }}</span><time :datetime="item.createdAt">{{ formatTime(item.createdAt, state.settings.timeZone) }}</time></div>
      <details @toggle="(event) => { if (event.target.open && !item.readAt && !busy) act(`read-${item.id}`, () => personalApi.read(item.id), '已读'); }"><summary><strong>{{ item.title }}</strong><span v-if="!item.readAt" class="personal-unread-label">未读</span></summary><div class="personal-message-body"><MarkdownBody :text="item.body" /></div></details>
      <div class="personal-row-actions"><span v-if="item.silent" class="personal-meta">免打扰期间留存</span><button v-if="!item.readAt" type="button" class="personal-link" :disabled="!!busy" @click="act(`read-${item.id}`, () => personalApi.read(item.id), '已读')">标为已读</button><button type="button" class="personal-link muted" :disabled="!!busy" @click="act(`delete-message-${item.id}`, () => personalApi.deleteMessage(item.id), '消息已移除')">移除</button></div>
    </article>
    <div class="personal-desk-foot"><span>{{ active.length }} 件事正在挂念</span><span>消息仅在本机保存</span></div>
  </div>
</template>
