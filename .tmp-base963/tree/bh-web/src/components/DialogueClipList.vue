<script setup>
import { computed, nextTick, ref, watch } from "vue";
import MarkdownBody from "./MarkdownBody.vue";
import { rewriteIsoToBeijing } from "../utils/beijingTime.js";

const props = defineProps({
  markdown: { type: String, default: "" },
  emptyText: { type: String, default: "无" },
});

const open = ref(false);
const active = ref(null);
const listEl = ref(/** @type {HTMLElement|null} */ (null));
const previewRefs = ref(/** @type {Record<number, HTMLElement|null>} */ ({}));
const overflowMap = ref(/** @type {Record<number, boolean>} */ ({}));
const followList = ref(true);
let lastMarkdownLen = 0;

/**
 * @param {string} raw
 */
function parseTurns(raw) {
  const text = rewriteIsoToBeijing(String(raw || "")).replace(/\r\n/g, "\n");
  if (!text.trim()) return [];
  const re = /^(\[[^\]]+\]) \[([^\]]+)\](.*)$/gm;
  /** @type {{ index: number, time: string, role: string, rest: string, headerLen: number }[]} */
  const heads = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    heads.push({
      index: m.index,
      time: m[1],
      role: m[2],
      rest: String(m[3] || ""),
      headerLen: m[0].length,
    });
  }
  if (!heads.length) {
    return [
      {
        id: 0,
        kind: "plain",
        roleLabel: "对话",
        time: "",
        meta: "",
        preview: text.trim(),
        full: text.trim(),
      },
    ];
  }
  return heads.map((h, i) => {
    const end = i + 1 < heads.length ? heads[i + 1].index : text.length;
    const body = text.slice(h.index + h.headerLen, end).replace(/^\n/, "").replace(/\n+$/, "");
    const meta = h.rest.trim();
    const preview = [meta, body].filter(Boolean).join("\n").trim() || "（空）";
    const full = [`${h.time} [${h.role}]${meta ? ` ${meta}` : ""}`, body].filter(Boolean).join("\n\n");
    const role = h.role;
    let kind = "plain";
    let roleLabel = role;
    if (/执行\s*Agent|干活/.test(role)) {
      kind = "worker";
      roleLabel = "执行 Agent";
    } else if (/融融/.test(role)) {
      kind = "rongrong";
      roleLabel = "融融";
    } else if (/待用户/.test(role)) {
      kind = "user";
      roleLabel = "待你确认";
    }
    return {
      id: i,
      kind,
      roleLabel,
      time: h.time,
      meta,
      preview,
      full,
    };
  });
}

const turns = computed(() => parseTurns(props.markdown));

function setPreviewEl(el, id) {
  if (el) previewRefs.value[id] = /** @type {HTMLElement} */ (el);
  else delete previewRefs.value[id];
}

function measureOverflow() {
  nextTick(() => {
    const next = {};
    for (const t of turns.value) {
      const el = previewRefs.value[t.id];
      next[t.id] = el ? el.scrollHeight > el.clientHeight + 1 : false;
    }
    overflowMap.value = next;
  });
}

function onListScroll() {
  const el = listEl.value;
  if (!el) return;
  followList.value = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
}

function scrollListToEnd() {
  nextTick(() => {
    const el = listEl.value;
    if (!el || !followList.value) return;
    el.scrollTop = el.scrollHeight;
  });
}

function afterContentChange() {
  const len = String(props.markdown || "").length;
  const grew = len > lastMarkdownLen;
  lastMarkdownLen = len;
  measureOverflow();
  // 固定 max-height，不再每次量卡片改高度（那是整页抖的主因）
  if (grew) scrollListToEnd();
}

function openTurn(t) {
  active.value = t;
  open.value = true;
}

watch(turns, afterContentChange, { flush: "post" });
watch(() => props.markdown, afterContentChange, { flush: "post" });
</script>

<template>
  <div v-if="!turns.length" class="dlg-empty">{{ emptyText }}</div>
  <div v-else ref="listEl" class="dlg-list" @scroll="onListScroll">
    <button
      v-for="t in turns"
      :key="t.id"
      type="button"
      class="dlg-card"
      :class="`dlg-card--${t.kind}`"
      @click="openTurn(t)"
    >
      <div class="dlg-head">
        <span class="dlg-role">{{ t.roleLabel }}</span>
        <span v-if="t.time" class="dlg-time">{{ t.time }}</span>
        <span class="dlg-more">{{ overflowMap[t.id] ? "点击看全文" : "查看" }}</span>
      </div>
      <div :ref="(el) => setPreviewEl(el, t.id)" class="dlg-preview">{{ t.preview }}</div>
    </button>
  </div>

  <el-dialog
    v-model="open"
    :title="active ? `${active.roleLabel} · 全文` : '全文'"
    width="720px"
    destroy-on-close
  >
    <div class="dlg-full">
      <MarkdownBody v-if="active" :text="active.full" />
    </div>
  </el-dialog>
</template>

<style scoped>
.dlg-empty {
  margin: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.dlg-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  /* 约 3 张卡片：固定高度，避免轮询时量高改 max-height 导致整页抖 */
  height: 280px;
  max-height: 280px;
  overflow-y: auto;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--bh-line, #e5e7eb);
  background: #0f141f;
  box-sizing: border-box;
}
.dlg-card {
  display: block;
  width: 100%;
  flex: 0 0 auto;
  text-align: left;
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--bh-line, #e5e7eb);
  background: #161b27;
  color: #e8eef6;
  cursor: pointer;
  font: inherit;
}
.dlg-card:hover {
  border-color: rgba(14, 138, 150, 0.45);
}
.dlg-card--worker {
  border-left: 3px solid #06b6d4;
}
.dlg-card--rongrong {
  border-left: 3px solid #818cf8;
}
.dlg-card--user {
  border-left: 3px solid #f59e0b;
}
.dlg-head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 4px;
  font-size: 12px;
}
.dlg-role {
  font-weight: 650;
}
.dlg-time {
  color: #94a3b8;
}
.dlg-more {
  margin-left: auto;
  color: #67e8f9;
  font-size: 12px;
}
.dlg-preview {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
  line-height: 1.45;
  font-family: var(--bh-font-mono, ui-monospace, Menlo, Consolas, monospace);
  max-height: calc(1.45em * 3);
}
.dlg-full {
  max-height: min(70vh, 640px);
  overflow: auto;
  padding: 4px 2px;
}
</style>
