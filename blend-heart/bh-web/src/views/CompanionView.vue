<script setup>
import { computed, defineAsyncComponent, h, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { openUiQaEnabled } from "../features/personal/workflowReadCard.js";
import ChatPanel from "../features/personal/ChatPanel.vue";
import TodayPanel from "../features/personal/TodayPanel.vue";
import CommitmentsPanel from "../features/personal/CommitmentsPanel.vue";
import MemoryPanel from "../features/personal/MemoryPanel.vue";
import RhythmPanel from "../features/personal/RhythmPanel.vue";
import { usePersonalAgent } from "../features/personal/usePersonalAgent.js";
import { useRongrongChat } from "../composables/useRongrongChat.js";
import { chatMood } from "../features/personal/chatMood.js";
import RongrongPet from "../features/personal/RongrongPet.vue";
import { PERSONAL_PANEL_EVENT } from "../features/personal/navigation.js";
import "../features/personal/personal.css";

const { state, error, loading, busy, notice, unread, refresh, act, checkNow } = usePersonalAgent();
const route = useRoute();
const enableOpenUi = computed(() => openUiQaEnabled(import.meta.env.VITE_BH_OPENUI_QA, route.query.openui));
const WorkflowReadCard = defineAsyncComponent({
  loader: () => import("../features/personal/WorkflowReadCard.vue"),
  errorComponent: { render: () => h('p', {role:'status'}, '试验卡片暂不可用，聊天不受影响。') },
});

const chat = useRongrongChat();
const petMood = computed(() => chatMood({ thinking: chat.thinking.value, connection: chat.connection.value, phase: chat.phase.value }));
const tab = ref("today");
const mobileSpace = ref(false);
const commitments = ref(null);
const memory = ref(null);
const chatPanel = ref(null);
const pendingCreate = ref("");
const tabs = [{ id: "today", label: "今日" }, { id: "commitments", label: "交给融融" }, { id: "memory", label: "记忆" }, { id: "rhythm", label: "设置" }];
const phase = computed(() => !state.value ? "正在连接" : !state.value.settings.enabled ? "主动陪伴已暂停" : state.value.policy.mode === "night" ? "充裕时段 · 正在陪伴" : "全天可聊 · 夜间整理");
async function create(kind) {
  pendingCreate.value = kind;
  tab.value = kind === "memory" ? "memory" : "commitments";
  mobileSpace.value = true;
  await nextTick();
  if (pendingCreate.value !== kind) return;
  const panel = kind === "memory" ? memory.value : commitments.value;
  if (panel) { panel.create(kind); pendingCreate.value = ""; }
}
watch(state, () => { if (pendingCreate.value) void create(pendingCreate.value); });
function openSettings() { pendingCreate.value = ""; tab.value = "rhythm"; mobileSpace.value = true; }
async function openToolbox() {
  pendingCreate.value = "";
  mobileSpace.value = false;
  await nextTick();
  await chatPanel.value?.openToolbox();
}
async function openPanel(panel) {
  if (panel === "settings") openSettings();
  if (panel === "toolbox") await openToolbox();
}
function requestedPanel(event) { void openPanel(event.detail); }
watch(() => route.query.panel, panel => { if (chatPanel.value) void openPanel(panel); }, { flush: "post" });
onMounted(() => {
  window.addEventListener(PERSONAL_PANEL_EVENT, requestedPanel);
  void openPanel(route.query.panel);
});
onUnmounted(() => window.removeEventListener(PERSONAL_PANEL_EVENT, requestedPanel));
</script>

<template>
  <div class="rr-personal" :class="{ 'show-mobile-space': mobileSpace }">
    <header class="personal-masthead">
      <div class="personal-brand"><RongrongPet :size="50" :state="petMood" interactive @press="openToolbox" /><div><h1>融融<span>个人助手</span></h1><p>{{ phase }}</p></div></div>
      <div class="personal-masthead-actions"><button type="button" class="personal-appearance-trigger" @click="openSettings">设置</button><button type="button" class="personal-rhythm-chip" @click="openSettings"><span class="personal-moon" aria-hidden="true">☾</span><span>{{ state?.settings.nightStart || '18:00' }} — {{ state?.settings.nightEnd || '09:00' }}<small>我的陪伴节奏</small></span><span aria-hidden="true">›</span></button></div>
    </header>
    <div class="personal-mobile-switch" aria-label="助手视图"><button type="button" :class="{ selected: !mobileSpace }" :aria-pressed="!mobileSpace" @click="mobileSpace = false">和融融聊聊</button><button type="button" :class="{ selected: mobileSpace }" :aria-pressed="mobileSpace" @click="mobileSpace = true">我的空间<span v-if="unread" class="personal-badge">{{ unread }}</span></button></div>
    <div class="personal-layout">
      <ChatPanel ref="chatPanel" class="personal-chat-area" :name="state?.profile.name || ''" @memory="create('memory')" @commitment="kind => create(kind || 'commitment')" @activity="refresh({ silent: true })">
        <template v-if="enableOpenUi" #chat-extra><WorkflowReadCard /></template>
      </ChatPanel>
      <aside class="personal-space" aria-label="我的个人空间">
        <nav class="personal-tabs" aria-label="个人空间栏目"><button v-for="item in tabs" :key="item.id" type="button" :class="{ selected: tab === item.id }" :aria-current="tab === item.id ? 'page' : undefined" @click="tab = item.id">{{ item.label }}<span v-if="item.id === 'today' && unread" class="personal-badge">{{ unread }}</span></button></nav>
        <div class="personal-space-scroll" :aria-busy="loading">
          <div v-if="loading" class="personal-loading" role="status"><span class="personal-loading-line" /><span class="personal-loading-line" /><p>正在打开你的个人空间…</p></div>
          <div v-if="error" class="personal-error-box" role="alert"><strong>这一步还没完成</strong><p>{{ error }}</p><button type="button" class="personal-link" :disabled="!!busy" @click="refresh()">重新连接</button></div>
          <p v-if="notice" class="personal-success" role="status">{{ notice }}</p>
          <template v-if="state">
            <TodayPanel v-if="tab === 'today'" :state="state" :busy="busy" :act="act" :check-now="checkNow" @commitment="create('commitment')" />
            <CommitmentsPanel v-if="tab === 'commitments'" ref="commitments" :state="state" :busy="busy" :act="act" />
            <MemoryPanel v-if="tab === 'memory'" ref="memory" :state="state" :busy="busy" :act="act" />
            <RhythmPanel v-if="tab === 'rhythm'" :state="state" :busy="busy" :act="act" />
          </template>
        </div>
      </aside>
    </div>
  </div>
</template>
