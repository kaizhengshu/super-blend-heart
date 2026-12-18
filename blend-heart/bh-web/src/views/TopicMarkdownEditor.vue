<template>
  <DocumentWorkbench class="topic-markdown-editor-page" :title="fileName" :hint="filePath !== fileName ? filePath : ''" :dirty="dirty" :focus="focused">
    <template #back><el-button size="small" @click="goBack">返回任务</el-button></template>
    <template #actions>
      <el-button v-if="!focused" size="small" :aria-pressed="fileTreeVisible" @click="toggleFileTree">文件</el-button>
      <el-button v-if="isMarkdown && !focused" size="small" :aria-pressed="tocVisible" @click="toggleToc">目录</el-button>
      <el-button v-if="mode === 'read' && isMarkdown" size="small" :aria-pressed="showSource" @click="showSource = !showSource">{{showSource ? '看预览' : '看源码'}}</el-button>
      <el-button v-if="mode === 'read' && canEdit" size="small" type="primary" @click="setMode('edit')">编辑</el-button>
      <template v-if="mode === 'edit'">
        <el-button size="small" :disabled="saving" @click="finishEdit">结束编辑</el-button>
        <el-button size="small" type="primary" :loading="saving" :disabled="!dirty || fileConflict" @click="saveFile">保存到源文件</el-button>
      </template>
      <el-button size="small" @click="toggleFullscreenWorkspace">{{ focused ? '退出全屏' : '全屏' }}</el-button>
    </template>
    <DocumentConflict v-if="fileConflict" :latest="latestVersion" :busy="checkingVersion"
      label="磁盘上的最新版本" @compare="compareVersion" @use-version="useLatestVersion" />
    <div v-if="saveError" class="tme-save-status" role="alert">{{saveError}}</div>
    <div v-else-if="saveNotice" class="tme-save-status good" role="status">{{saveNotice}}</div>
    <el-alert v-if="loadError" type="error" :title="loadError" :closable="false" show-icon style="margin-bottom: 12px" />

    <div class="tme-topbar" v-if="mode === 'edit' && isMarkdown">
      <el-button size="small" @mousedown.prevent @click="undo">↶</el-button>
      <el-button size="small" @mousedown.prevent @click="redo">↷</el-button>
      <el-divider direction="vertical" />
      <el-button size="small" @mousedown.prevent @click="applyHeading(1)">H1</el-button>
      <el-button size="small" @mousedown.prevent @click="applyHeading(2)">H2</el-button>
      <el-button size="small" @mousedown.prevent @click="applyHeading(3)">H3</el-button>
      <el-divider direction="vertical" />
      <el-button size="small" @mousedown.prevent @click="applyTextStrong">B</el-button>
      <el-button size="small" @mousedown.prevent @click="applyTextItalic">I</el-button>
      <el-button size="small" @mousedown.prevent @click="applyTextStrike">S</el-button>
      <el-button size="small" @mousedown.prevent @click="insertLink">链接</el-button>
      <el-divider direction="vertical" />
      <el-button size="small" @mousedown.prevent @click="applyInlineCode">代码</el-button>
      <el-button size="small" @mousedown.prevent @click="insertCodeBlock">代码块</el-button>
      <el-button size="small" @mousedown.prevent @click="insertTable">表格</el-button>
      <el-button size="small" @mousedown.prevent @click="insertHorizontalRule">分隔线</el-button>
      <el-divider direction="vertical" />
      <el-button size="small" @mousedown.prevent @click="insertUnorderedList">无序列表</el-button>
      <el-button size="small" @mousedown.prevent @click="insertOrderedList">有序列表</el-button>
      <el-button size="small" @mousedown.prevent @click="insertTaskList">任务列表</el-button>
      <el-button size="small" @mousedown.prevent @click="insertBlockquote">引用</el-button>
      <el-divider direction="vertical" />
      <el-button size="small" @mousedown.prevent @click="insertMermaid">Mermaid</el-button>
    </div>

    <div :class="['tme-layout', mode === 'edit' ? 'is-edit' : 'is-read', showToc ? 'toc-on' : 'toc-off', showTree ? 'tree-on' : 'tree-off', focused ? 'is-fullscreen' : '']">
      <aside :class="['tme-file-tree', showTree ? 'is-open' : 'is-collapsed']">
        <template v-if="showTree">
          <div class="tme-tree-title">
            <span>文件</span>
            <el-button link size="small" @click="toggleFileTree">◀</el-button>
          </div>
          <div class="tme-tree-content">
        <el-skeleton v-if="fileTreeLoading" :rows="6" animated />
        <el-alert v-else-if="fileTreeError" :title="fileTreeError" type="error" :closable="false" />
        <template v-else>
          <div class="tme-tree-group">
            <div class="tme-tree-group-title">开题底座</div>
            <button
              v-for="file in topicFiles"
              :key="`topic-${file.path}`"
              :class="['tme-file-item', isSelectedFile(file, 'topic') && 'is-selected']"
              @click="selectFile(file, 'topic')"
            >
              <span class="tme-file-icon">📄</span>
              <span class="tme-file-label">{{ getDisplayFileName(file) }}</span>
              <span class="tme-file-type">MD</span>
            </button>
          </div>
          <div class="tme-tree-group">
            <div class="tme-tree-group-title">Pack 产出</div>
            <el-tree
              :data="outputTree"
              node-key="path"
              default-expand-all
              :expand-on-click-node="false"
              @node-click="file => !file.isDir && selectFile(file, 'output')"
            >
              <template #default="{ data: file }">
                <span :class="['tme-tree-node', isSelectedFile(file, 'output') && 'is-selected']" :title="file.absolutePath || file.path">
                  <span>{{ file.isDir ? '📁' : '📄' }}</span>
                  <span>{{ file.label || getDisplayFileName(file) }}</span>
                </span>
              </template>
            </el-tree>
          </div>
        </template>
          </div>
        </template>
      </aside>
      <section class="tme-editor-pane" :class="{'single-pane':!isMarkdown}">
        <div v-if="loading" class="tme-save-status" role="status">正在读取文件…</div>
        <template v-else-if="mode === 'read' && sourceMeta">
          <pre v-if="isMarkdown && showSource" class="tme-preview tme-raw"><code>{{source}}</code></pre>
          <DocumentCanvas v-else-if="!isMarkdown" :key="filePath" :name="fileName" :content="source" :binary="sourceMeta.binary" />
          <div v-else ref="previewRef" class="tme-preview" v-html="renderedHtml" @click="handlePreviewClick" @keydown="handleDiagramKeydown" @dblclick="handlePreviewDoubleClick" />
        </template>
        <template v-else-if="mode === 'edit'">
            <textarea
            ref="sourceRef"
            class="tme-source"
            v-model="source"
            spellcheck="false"
            aria-label="研发任务文件正文"
            @select="captureSourceState"
            @click="captureSourceState"
            @keyup="captureSourceState"
            @input="onSourceInput"
            @scroll.passive="syncSourceScrollToPreview"
          />
          <div v-if="isMarkdown" class="tme-editor-preview">
            <div class="tme-preview-title">实时预览</div>
            <div
              ref="previewRef"
              class="tme-preview"
              v-html="renderedHtml"
              @click="handlePreviewClick"
              @keydown="handleDiagramKeydown"
              @scroll.passive="syncPreviewScrollToSource"
            />
          </div>
        </template>
      </section>
      <aside class="tme-toc" :class="showToc ? 'is-open' : 'is-collapsed'">
        <template v-if="showToc">
          <div class="tme-toc-title">
            <span>目录</span>
            <el-button link size="small" @click="toggleToc">▶</el-button>
          </div>
          <el-empty v-if="!tocItems.length" description="暂无标题" />
          <ul class="tme-toc-list" v-else>
            <li
              v-for="item in tocItems"
              :key="item.id"
              :style="{ paddingLeft: (item.level - 1) * 12 + 'px' }"
            >
              <button type="button" @click="jumpToToc(item.id)">{{ item.text }}</button>
            </li>
          </ul>
        </template>
      </aside>
    </div>
    <el-dialog v-model="diagramVisible" title="Mermaid 大图" width="94vw" top="3vh" append-to-body destroy-on-close>
      <div class="tme-diagram-toolbar">
        <el-button :disabled="diagramZoom <= 0.25" @click="diagramZoom = Math.max(0.25, diagramZoom - 0.25)">缩小</el-button>
        <span>{{ Math.round(diagramZoom * 100) }}%</span>
        <el-button :disabled="diagramZoom >= 4" @click="diagramZoom = Math.min(4, diagramZoom + 0.25)">放大</el-button>
        <el-button @click="diagramZoom = 1">重置</el-button>
      </div>
      <div class="tme-diagram-viewport" :class="{ 'is-dragging': diagramDragging }"
        @wheel.prevent="zoomDiagramAtPointer" @pointerdown="startDiagramDrag"
        @pointermove="moveDiagramDrag" @pointerup="endDiagramDrag"
        @pointercancel="endDiagramDrag" @lostpointercapture="diagramDragging = false">
        <img :src="diagramUrl" alt="Mermaid 放大图" draggable="false" :style="{ width: `${diagramWidth * diagramZoom}px` }" />
      </div>
    </el-dialog>
  </DocumentWorkbench>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from "vue-router";
import DOMPurify from "dompurify";
import DocumentWorkbench from "../components/documents/DocumentWorkbench.vue";
import DocumentCanvas from "../components/documents/DocumentCanvas.vue";
import DocumentConflict from "../components/documents/DocumentConflict.vue";
import { confirmDocumentNavigation, writeDocumentSnapshot } from "../components/documents/documentSave.mjs";
import { useDocumentFullscreen } from "../components/documents/useDocumentFullscreen.js";
import { useAutoReloadGuard } from "../composables/useAutoReloadGuard.js";
import { marked } from "marked";
import { getTopicFileContent, getTopicFiles, saveTopicFileContent } from "../api.js";

const route = useRoute();
const router = useRouter();
const renderer = new marked.Renderer();

const topicId = computed(() => String(route.params.id || ""));
const filePath = computed(() => normalizeEditorPath(String(route.query.path || ""), { topicId: topicId.value }));
const fileRoot = computed(() => (route.query.root === "output" ? "output" : "topic"));
const fileName = computed(() => {
  if (!filePath.value) return "文档工作台";
  const parts = filePath.value.split("/");
  return parts[parts.length - 1] || "文档工作台";
});
const sourceRef = ref(null);
const previewRef = ref(null);
const source = ref("");
const sourceMeta = ref(null);
const renderedHtml = ref("");
const lastSourceCursor = ref(0);
const lastSourceScrollRatio = ref(0);
const editReturnScrollRatio = ref(0);
const tocItems = ref([]);
const tocVisible = ref(!matchMedia("(max-width: 1100px)").matches);
const showSource = ref(false);
const mode = ref("read");
const loading = ref(false);
const loadError = ref("");
const modifiedAt = ref(null);
const saving = ref(false);
const history = ref([]);
const redoHistory = ref([]);
const mermaidCache = ref(new Map());
const fileConflict = ref(false);
const fileTreeVisible = ref(!matchMedia("(max-width: 800px)").matches);
const {focused, toggle:toggleFullscreenWorkspace} = useDocumentFullscreen();
const latestVersion = ref(null);
const checkingVersion = ref(false);
const saveError = ref("");
const saveNotice = ref("");
const dirty = computed(() => !!sourceMeta.value && source.value !== String(sourceMeta.value.content ?? ""));
useAutoReloadGuard(() => dirty.value || saving.value);
let navigating = false;
const fileTreeLoading = ref(false);
const fileTreeError = ref("");
const topicFiles = ref([]);
const outputFiles = ref([]);
const outputTree = ref([]);
const diagramVisible = ref(false);
const diagramUrl = ref("");
const diagramWidth = ref(1000);
const diagramZoom = ref(1);
const diagramDragging = ref(false);
let diagramDrag = null;

async function zoomDiagramAtPointer(event) {
  const viewport = event.currentTarget;
  const rect = viewport.getBoundingClientRect();
  const x = event.clientX - rect.left;
  const y = event.clientY - rect.top;
  const previous = diagramZoom.value;
  const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1);
  const next = Math.min(4, Math.max(0.25, previous * Math.exp(-delta * 0.002)));
  const left = (viewport.scrollLeft + x) * next / previous - x;
  const top = (viewport.scrollTop + y) * next / previous - y;
  diagramZoom.value = next;
  await nextTick();
  viewport.scrollLeft = left;
  viewport.scrollTop = top;
}

function startDiagramDrag(event) {
  if (event.button !== 0) return;
  const viewport = event.currentTarget;
  event.preventDefault();
  viewport.setPointerCapture(event.pointerId);
  diagramDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
  diagramDragging.value = true;
}

function moveDiagramDrag(event) {
  if (!diagramDragging.value || diagramDrag?.id !== event.pointerId) return;
  event.currentTarget.scrollLeft = diagramDrag.left - (event.clientX - diagramDrag.x);
  event.currentTarget.scrollTop = diagramDrag.top - (event.clientY - diagramDrag.y);
}

function endDiagramDrag(event) {
  if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  diagramDragging.value = false;
  diagramDrag = null;
}
const skipHistory = ref(false);
const editReturnCursor = ref(0);
const pendingSaveReturnCursor = ref(0);

function toggleFileTree() { fileTreeVisible.value = !fileTreeVisible.value; }
function toggleToc() { tocVisible.value = !tocVisible.value; }

function escapeHtml(raw) {
  const s = String(raw || "");
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function sanitizeMermaidSource(raw) {
  const normalized = String(raw || "").replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  if (!lines.length || (lines[0] || "").trim() !== "---") {
    return { source: normalized.trim(), hasFrontMatter: false, title: "" };
  }

  let end = -1;
  for (let i = 1; i < lines.length; i++) {
    if ((lines[i] || "").trim() === "---") {
      end = i;
      break;
    }
  }
  if (end < 0) {
    return { source: normalized.trim(), hasFrontMatter: false, title: "" };
  }

  const fm = lines.slice(1, end).join("\n");
  const titleMatch = fm.split("\n").find((l) => /^title\s*:/i.test((l || "").trim()));
  const title = titleMatch ? titleMatch.replace(/^title\s*:\s*/i, "").trim() : "";
  const body = lines.slice(end + 1).join("\n");
  const source = body.trim();
  return { source, hasFrontMatter: true, title };
}

function fallbackMermaidSource(source) {
  const normalized = String(source || "").replace(/\r\n/g, "\n").trim();
  if (!normalized.toLowerCase().startsWith("swimlane-beta")) {
    return normalized;
  }
  return normalized.replace(/^\s*swimlane-beta/i, "flowchart");
}

function getMermaidRenderCandidates(rawSource) {
  const firstPass = sanitizeMermaidSource(rawSource);
  const candidates = [firstPass.source];
  const swimlaneFallback = fallbackMermaidSource(firstPass.source);
  if (swimlaneFallback !== firstPass.source) {
    candidates.push(swimlaneFallback);
  }
  return {
    candidates,
    frontMatter: firstPass,
  };
}

const isMarkdown = computed(() => Boolean(sourceMeta.value?.isMarkdown ?? sourceMeta.value?.markdown));
const canEdit = computed(() => !loading.value && sourceMeta.value?.binary !== true && typeof sourceMeta.value?.content === "string" && modifiedAt.value != null);
const showTree = computed(() => fileTreeVisible.value && !focused.value);
const showToc = computed(() => isMarkdown.value && (mode.value === "edit" || !showSource.value) && tocVisible.value && !focused.value);

renderer.code = function (code, lang = "", escaped = false) {
  const isObj = code && typeof code === "object";
  const raw = isObj ? String(code.text || "") : String(code || "");
  const language = isObj ? String(code.lang || lang || "") : String(lang || "");
  if ((language || "").toLowerCase().includes("mermaid")) {
    return `<pre class="md-mermaid" data-mermaid-code="${encodeURIComponent(raw)}"></pre>`;
  }
  const safe = escaped ? raw : escapeHtml(raw);
  return `<pre><code>${safe}</code></pre>`;
};

function isExternalHref(href) {
  return /^(https?|mailto|tel):/i.test(href);
}

function parseMarkdownLink(href) {
  const src = String(href || "").trim();
  if (!src) return null;
  const [rawPath, rawAnchor] = src.split("#", 2);
  return {
    raw: src,
    path: rawPath,
    anchor: rawAnchor || "",
  };
}

function normalizeMarkdownPath(raw, currentPath) {
  if (!raw) return "";
  if (raw.startsWith("/")) return raw.replace(/^\/+/, "");
  if (!raw.includes("/") && !raw.includes("\\")) return raw;
  const base = String(currentPath || "").replace(/\\/g, "/");
  const baseDir = base.includes("/") ? base.replace(/\/[^/]*$/, "") : "";
  const full = (baseDir ? `${baseDir}/${raw}` : raw).replace(/\\/g, "/");
  const normalized = full
    .split("/")
    .reduce((arr, seg) => {
      if (!seg || seg === ".") return arr;
      if (seg === "..") {
        arr.pop();
        return arr;
      }
      arr.push(seg);
      return arr;
    }, [])
    .join("/");
  return normalized;
}

function getDisplayFileName(node) {
  const raw = String(node?.path || node?.name || node?.label || "").trim();
  if (!raw) return "";
  return raw.split("/").slice(-1)[0] || raw;
}

function normalizeFileNodePath(raw, options = {}) {
  const stripTopicPrefix = Boolean(options.stripTopicPrefix);
  const topicTag = stripTopicPrefix ? topicId.value : "";
  return normalizeEditorPath(String(raw || ""), { topicId: topicTag });
}

function normalizeFilePathValue(v) {
  return normalizeEditorPath(String(v || ""), { topicId: topicId.value }).replace(/\/+$/g, "");
}

function normalizeEditorPath(raw, options = {}) {
  const topicIdTag = String(options.topicId || "").trim();
  const rawValue = String(raw || "").replace(/\\/g, "/").trim();
  if (!rawValue) return "";
  const parts = rawValue
    .split("/")
    .map((p) => p.trim())
    .filter((p) => p && p !== ".");
  const out = [];
  for (const p of parts) {
    if (p === "..") {
      if (out.length) out.pop();
      continue;
    }
    out.push(p);
  }
  while (out.length > 1 && out[0] === out[1]) out.shift();
  if (topicIdTag && out.length > 1 && out[0] === topicIdTag && out[1] === topicIdTag) {
    out.shift();
  }
  return out.join("/");
}

function isTopicAnchorFile(node) {
  const filename = String(getDisplayFileName(node)).toLowerCase();
  return filename === "topic-progress.md" || filename === "task-topic.md" || filename === "task-tpoic.md";
}

function dedupeNodesByPath(list) {
  const map = new Map();
  for (const item of list || []) {
    const p = normalizeFilePathValue(item?.path || item?.label || "");
    if (!p) continue;
    if (!map.has(p)) map.set(p, { ...item, path: p });
  }
  return [...map.values()];
}

function findAnyFileTarget(targetPath) {
  const normalizedTarget = normalizeEditorPath(targetPath, { topicId: topicId.value });
  if (!normalizedTarget) return null;
  const curPath = String(filePath.value || "").replace(/\\/g, "/");
  const currentDir = curPath.includes("/") ? curPath.replace(/\/[^/]*$/, "") : "";
  const inRoot = (list) => {
    if (!normalizedTarget.includes("/") && currentDir) {
      const inCurrentDir = list.find((item) => normalizeFilePathValue(item.path) === normalizeEditorPath(`${currentDir}/${normalizedTarget}`, { topicId: topicId.value }));
      if (inCurrentDir) return inCurrentDir;
    }
    const exact = list.find((item) => normalizeFilePathValue(item.path) === normalizedTarget);
    if (exact) return exact;
    if (normalizedTarget.includes("/")) return null;
    const sameName = list.find((item) => normalizeEditorPath(item.path, { topicId: topicId.value }).split("/").slice(-1)[0] === normalizedTarget);
    return sameName || null;
  };
  const outList = outputFiles.value || [];
  const topicList = topicFiles.value || [];
  const inOutput = inRoot(outList);
  const inTopic = inRoot(topicList);
  if (fileRoot.value === "output" && inOutput) return { file: inOutput, root: "output" };
  if (fileRoot.value !== "output" && inTopic) return { file: inTopic, root: "topic" };
  if (inOutput) return { file: inOutput, root: "output" };
  if (inTopic) return { file: inTopic, root: "topic" };
  return null;
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function captureSourceState() {
  const sourceEl = sourceRef.value;
  if (!sourceEl) return;
  const sel = getSelection();
  lastSourceCursor.value = sel.start;
  const maxScroll = Math.max(sourceEl.scrollHeight - sourceEl.clientHeight, 1);
  lastSourceScrollRatio.value = clamp01(sourceEl.scrollTop / maxScroll);
}

function syncSourceScrollToCursor(cursorPos, ratio) {
  const sourceEl = sourceRef.value;
  if (!sourceEl) return;
  const maxScroll = Math.max(sourceEl.scrollHeight - sourceEl.clientHeight, 0);
  if (maxScroll <= 0) return;
  const totalSourceLength = String(source.value || "").length || 1;
  const targetRatio = Number.isFinite(ratio)
    ? clamp01(ratio)
    : clamp01Pos(cursorPos) / totalSourceLength;
  sourceEl.scrollTop = maxScroll * targetRatio;
}

const isSyncingScroll = ref(false);

function syncSourceScrollToPreview() {
  if (!mode.value || mode.value !== "edit") return;
  if (isSyncingScroll.value) return;
  const sourceEl = sourceRef.value;
  const previewEl = previewRef.value;
  if (!sourceEl || !previewEl) return;
  const sourceMax = sourceEl.scrollHeight - sourceEl.clientHeight;
  const previewMax = previewEl.scrollHeight - previewEl.clientHeight;
  if (sourceMax <= 0 || previewMax <= 0) return;
  const ratio = clamp01(sourceEl.scrollTop / sourceMax);
  lastSourceScrollRatio.value = ratio;
  isSyncingScroll.value = true;
  requestAnimationFrame(() => {
    previewEl.scrollTop = ratio * previewMax;
    isSyncingScroll.value = false;
  });
}

function syncPreviewScrollToSource() {
  if (!mode.value || mode.value !== "edit") return;
  if (isSyncingScroll.value) return;
  const sourceEl = sourceRef.value;
  const previewEl = previewRef.value;
  if (!sourceEl || !previewEl) return;
  const sourceMax = sourceEl.scrollHeight - sourceEl.clientHeight;
  const previewMax = previewEl.scrollHeight - previewEl.clientHeight;
  if (sourceMax <= 0 || previewMax <= 0) return;
  const ratio = clamp01(previewEl.scrollTop / previewMax);
  lastSourceScrollRatio.value = ratio;
  isSyncingScroll.value = true;
  requestAnimationFrame(() => {
    sourceEl.scrollTop = ratio * sourceMax;
    isSyncingScroll.value = false;
  });
}

function isMarkdownPath(linkPath) {
  return /\.(md|markdown)(\?.*)?$/i.test(String(linkPath || ""));
}

renderer.link = function (href = "", title, text) {
  const info = parseMarkdownLink(href);
  if (!info) {
    return `<a href=\"#\">${text}</a>`;
  }

  const safeText = escapeHtml(text);
  const safeTitle = title ? ` title=\"${escapeHtml(title)}\"` : "";
  const safeHref = escapeHtml(info.raw);
  if (!info.raw || info.raw.startsWith("#")) {
    const anchor = escapeHtml(info.anchor || "");
    return `<a href=\"#${anchor}\" data-md-anchor=\"${anchor}\"${safeTitle}>${safeText}</a>`;
  }

  if (isExternalHref(info.raw)) {
    return `<a href=\"${safeHref}\" target=\"_blank\" rel=\"noopener noreferrer\"${safeTitle}>${safeText}</a>`;
  }

  const normalized = normalizeMarkdownPath(info.path, filePath.value);
  const target = findAnyFileTarget(normalized);
  if (target) {
    return `<a href=\"#\" data-md-file=\"${escapeHtml(target.file.path)}\" data-md-root=\"${escapeHtml(target.root)}\"${safeTitle}>${safeText}</a>`;
  }
  if (isMarkdownPath(info.path) || !info.path.includes("://")) {
    return `<a href=\"#\" data-md-disabled=\"1\" data-md-href=\"${safeHref}\"${safeTitle}>${safeText}</a>`;
  }

  return `<a href=\"#\" data-md-disabled=\"1\" data-md-href=\"${safeHref}\"${safeTitle}>${safeText}</a>`;
};

function setMode(nextMode, options = {}) {
  if (nextMode === mode.value) return;
  if (nextMode === "read") {
    const fromSelection = Number.isFinite(options.cursor) ? options.cursor : getSelection().start;
    const keepCursor = Number.isFinite(fromSelection) && fromSelection >= 0 ? fromSelection : lastSourceCursor.value;
    editReturnCursor.value = clamp01Pos(keepCursor);
    editReturnScrollRatio.value = Number.isFinite(options.previewScrollRatio)
      ? clamp01(options.previewScrollRatio)
      : lastSourceScrollRatio.value;
    mode.value = "read";
    nextTick(() => movePreviewToCursor(editReturnCursor.value, editReturnScrollRatio.value));
    return;
  }
  if (!canEdit.value || saving.value) return;
  mode.value = "edit";
  const targetPos = Number.isFinite(pendingSaveReturnCursor.value)
    ? pendingSaveReturnCursor.value
    : Number.isFinite(options.cursor)
      ? options.cursor
      : lastSourceCursor.value;
  const targetRatio = Number.isFinite(options.editScrollRatio) ? options.editScrollRatio : lastSourceScrollRatio.value;
  pendingSaveReturnCursor.value = 0;
  nextTick(() => {
    const sourceEl = sourceRef.value;
    if (!sourceEl) return;
    sourceEl.focus();
    setSelection(clamp01Pos(targetPos), clamp01Pos(targetPos));
    nextTick(() => {
      syncSourceScrollToCursor(targetPos, targetRatio);
      captureSourceState();
      syncSourceScrollToPreview();
    });
  });
}

function getSelection() {
  const el = sourceRef.value;
  return {
    start: el?.selectionStart || 0,
    end: el?.selectionEnd || 0,
  };
}

function clamp01Pos(pos) {
  const total = source.value?.length || 0;
  if (!Number.isFinite(pos)) return 0;
  return Math.max(0, Math.min(total, pos));
}

function getSourceLineRatioByCursor(cursorPos) {
  const lines = String(source.value || "").replace(/\r\n/g, "\n").split("\n");
  if (!lines.length) return 0;
  const target = clamp01Pos(cursorPos);
  let current = 0;
  let lineIndex = 0;
  for (let i = 0; i < lines.length; i++) {
    if (current + lines[i].length + 1 <= target) {
      current += lines[i].length + 1;
      lineIndex = i + 1;
      continue;
    }
    lineIndex = i;
    break;
  }
  return lines.length > 1 ? clamp01(lineIndex / (lines.length - 1)) : 0;
}

function movePreviewToCursor(cursorPos, ratio) {
  const previewEl = previewRef.value;
  if (!previewEl || !source.value) return;
  const maxTop = Math.max(previewEl.scrollHeight - previewEl.clientHeight, 0);
  if (maxTop <= 0) return;
  if (Number.isFinite(ratio)) {
    previewEl.scrollTop = maxTop * clamp01(ratio);
    return;
  }
  const src = String(source.value).replace(/\r\n/g, "\n");
  const target = clamp01Pos(cursorPos);
  const lines = src.split("\n");
  let current = 0;
  let lineIndex = 0;
  for (let i = 0; i < lines.length; i++) {
    if (current + lines[i].length + 1 <= target) {
      current += lines[i].length + 1;
      lineIndex = i + 1;
      continue;
    }
    lineIndex = i;
    break;
  }
  const totalLines = Math.max(lines.length, 1);
  const targetRatio = totalLines > 1 ? lineIndex / (totalLines - 1) : 0;
  previewEl.scrollTop = maxTop * targetRatio;
}

function setSelection(start, end) {
  const el = sourceRef.value;
  if (!el) return;
  el.focus();
  el.setSelectionRange(start, end);
  captureSourceState();
}

function pushUndoState() {
  const sel = getSelection();
  const last = history.value[history.value.length - 1];
  if (last && last.value === source.value && last.start === sel.start && last.end === sel.end) return;
  history.value.push({ value: source.value, start: sel.start, end: sel.end });
  if (history.value.length > 300) history.value.shift();
}

function clearHistories() {
  history.value = [{ value: source.value, start: 0, end: 0 }];
  redoHistory.value = [];
}

function onSourceInput() {
  if (skipHistory.value) return;
  pushUndoState();
  redoHistory.value = [];
  nextTick(captureSourceState);
}

function undo() {
  if (history.value.length < 2) return;
  const current = { value: source.value, start: getSelection().start, end: getSelection().end };
  const prev = history.value.pop();
  redoHistory.value.push(current);
  skipHistory.value = true;
  source.value = prev.value;
  nextTick(() => {
    setSelection(prev.start, prev.end);
    skipHistory.value = false;
  });
}

function redo() {
  if (!redoHistory.value.length) return;
  const next = redoHistory.value.pop();
  const current = { value: source.value, start: getSelection().start, end: getSelection().end };
  history.value.push(current);
  skipHistory.value = true;
  source.value = next.value;
  nextTick(() => {
    setSelection(next.start, next.end);
    skipHistory.value = false;
  });
}

function applyEdit(mutator, cursorToStart, cursorToEnd) {
  const { start, end } = getSelection();
  const result = mutator(source.value, start, end);
  if (!result || typeof result.nextValue !== "string") return;
  pushUndoState();
  const next = result.nextValue;
  const cStart = Number.isFinite(cursorToStart) ? cursorToStart : result.cursorStart;
  const cEnd = Number.isFinite(cursorToEnd) ? cursorToEnd : result.cursorEnd;
  skipHistory.value = true;
  source.value = next;
  nextTick(() => {
    setSelection(cStart, cEnd);
    skipHistory.value = false;
  });
  redoHistory.value = [];
}

function wrapSelection(before, after, placeholder) {
  applyEdit((text, start, end) => {
    const current = text.slice(start, end);
    const raw = current || placeholder;
    const nextValue = text.slice(0, start) + before + raw + after + text.slice(end);
    const base = start + before.length;
    return {
      nextValue,
      cursorStart: current ? base : base,
      cursorEnd: base + (current ? raw.length : raw.length),
    };
  });
}

function applyHeading(level) {
  const prefix = "#".repeat(level) + " ";
  applyLinePrefix(prefix);
}

function applyLinePrefix(prefix) {
  applyEdit((text, start, end) => {
    let lineStart = text.lastIndexOf("\n", Math.max(0, start - 1));
    let lineEnd = text.indexOf("\n", end);
    if (lineEnd < 0) lineEnd = text.length;
    lineStart = lineStart < 0 ? 0 : lineStart + 1;

    const block = text.slice(lineStart, lineEnd);
    const lines = block.split("\n").map((line) => (line ? `${prefix}${line}` : prefix.trimEnd()));
    const nextBlock = lines.join("\n");
    const nextValue = `${text.slice(0, lineStart)}${nextBlock}${text.slice(lineEnd)}`;
    const selStart = lineStart + nextBlock.length;
    return {
      nextValue,
      cursorStart: selStart,
      cursorEnd: selStart,
    };
  });
}

function applyTextStrong() {
  wrapSelection("**", "**", "加粗文本");
}

function applyTextItalic() {
  wrapSelection("*", "*", "斜体");
}

function applyTextStrike() {
  wrapSelection("~~", "~~", "删除线");
}

function insertLink() {
  const { start, end } = getSelection();
  const current = source.value.slice(start, end);
  if (current) {
    wrapSelection("[", "](https://)", current);
  } else {
    applyEdit(() => {
      const mark = "[链接文本](https://)";
      const nextValue = source.value.slice(0, start) + mark + source.value.slice(end);
      return { nextValue, cursorStart: start + 1, cursorEnd: start + 4 };
    });
  }
}

function applyInlineCode() {
  wrapSelection("`", "`", "code");
}

function insertCodeBlock() {
  applyEdit((text, start, end) => {
    const current = text.slice(start, end) || "代码";
    const block = "```" + "\n" + current + "\n```";
    return { nextValue: text.slice(0, start) + block + text.slice(end), cursorStart: start + 4 + current.length, cursorEnd: start + 4 + current.length };
  });
}

function insertTable() {
  const snippet = "| 标题1 | 标题2 |\n| --- | --- |\n| 文本 | 文本 |\n";
  insertAtCursor(snippet, snippet.length);
}

function insertHorizontalRule() {
  insertAtCursor("\n---\n", 5);
}

function insertUnorderedList() {
  applyLinesPrefix("- ");
}

function insertOrderedList() {
  applyLinesPrefix((_, i) => `${i + 1}. `);
}

function insertTaskList() {
  applyLinesPrefix("- [ ] ");
}

function insertBlockquote() {
  applyLinesPrefix("> ");
}

function insertMermaid() {
  const block = "```mermaid\n" + "graph TD\n  A[开始] --> B[结束]\n" + "```";
  insertAtCursor(block, block.length);
}

function insertAtCursor(value, newCursor) {
  const { start, end } = getSelection();
  applyEdit(() => {
    const nextValue = `${source.value.slice(0, start)}${value}${source.value.slice(end)}`;
    const cursor = Number.isFinite(newCursor) ? start + newCursor : start + value.length;
    return { nextValue, cursorStart: cursor, cursorEnd: cursor };
  }, null, null);
}

function applyLinesPrefix(prefixer) {
  applyEdit((text, start, end) => {
    const lineStart = text.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const lineEnd = text.indexOf("\n", end);
    const endIndex = lineEnd < 0 ? text.length : lineEnd;
    const block = text.slice(lineStart, endIndex);
    const leadingLineCount = lineStart ? text.slice(0, lineStart).split("\n").length - 1 : 0;
    const lines = block.split("\n");
    const outLines = lines.map((line, i) => {
      if (!line) return "";
      return `${typeof prefixer === "function" ? prefixer(line, leadingLineCount + i) : prefixer}${line}`;
    });
    const nextBlock = outLines.join("\n");
    const nextValue = text.slice(0, lineStart) + nextBlock + text.slice(endIndex);
    return { nextValue, cursorStart: lineStart + nextBlock.length, cursorEnd: lineStart + nextBlock.length };
  });
}

function buildToc(raw) {
  const lines = String(raw || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  const used = {};
  let lineIndex = 0;
  let charOffset = 0;
  for (const ln of lines) {
    const m = ln.match(/^(#{1,6})\s+(.*)$/);
    if (m) {
      const level = m[1].length;
      const text = m[2].trim();
      if (text) {
        const base = text
          .toLowerCase()
          .replace(/[`_*~]/g, "")
          .replace(/[^\u4e00-\u9fa5a-z0-9\s-_.]/gi, "")
          .trim()
          .replace(/\s+/g, "-") || "section";
        used[base] = (used[base] || 0) + 1;
        const id = used[base] === 1 ? base : `${base}-${used[base]}`;
        out.push({ id, text, level, line: lineIndex, charIndex: charOffset });
      }
    }
    charOffset += ln.length + 1;
    lineIndex += 1;
  }
  tocItems.value = out;
  return out;
}

function renderMarkdown(mdText) {
  const headings = buildToc(mdText);
  const html = marked.parse(mdText || "", { gfm: true, breaks: true, renderer });
  renderedHtml.value = DOMPurify.sanitize(html, { USE_PROFILES:{html:true} });
  nextTick(() => syncTocAndMermaid(headings));
}

async function syncTocAndMermaid(headings) {
  if (!previewRef.value) return;
  const headingsDom = Array.from(previewRef.value.querySelectorAll("h1,h2,h3,h4,h5,h6"));
  headingsDom.forEach((node, idx) => {
    const target = headings[idx];
    if (target?.id) node.id = target.id;
  });

  const blocks = Array.from(previewRef.value.querySelectorAll("pre.md-mermaid"));
  if (!blocks.length) return;
  await renderMermaidBlocks(blocks);
  for (const block of blocks) {
    if (!block.querySelector("svg")) continue;
    block.tabIndex = 0;
    block.setAttribute("role", "button");
    block.setAttribute("aria-label", "放大查看 Mermaid 图");
    block.title = "点击放大查看";
  }
}

function openDiagram(target) {
  const svg = target?.closest(".md-mermaid")?.querySelector("svg");
  if (!svg) return false;
  const copy = svg.cloneNode(true);
  const viewBox = svg.viewBox?.baseVal;
  const width = viewBox?.width || svg.getBoundingClientRect().width || 1000;
  const height = viewBox?.height || svg.getBoundingClientRect().height || 600;
  copy.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  copy.style.maxWidth = "none";
  diagramUrl.value = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  diagramWidth.value = Math.max(width, 1000);
  diagramZoom.value = 1;
  diagramDragging.value = false;
  diagramVisible.value = true;
  return true;
}

function handleDiagramKeydown(event) {
  if ((event.key === "Enter" || event.key === " ") && openDiagram(event.target)) event.preventDefault();
}

async function renderMermaidBlocks(blocks) {
  if (!blocks.length) return;
  let mermaidLib;
  try {
    const mod = await import("mermaid");
    mermaidLib = mod.default || mod;
    // Always initialize explicitly. Mermaid 11 keeps a config object even before
    // initialize() has been called, so checking mermaidLib.config skips setup and
    // leaves its default error renderer active. That renderer injects a second
    // error message when render() rejects, resulting in duplicate errors in the UI.
    mermaidLib.initialize({
      startOnLoad: false,
      securityLevel: "loose",
      suppressErrorRendering: true,
    });
  } catch (e) {
    for (const block of blocks) {
      block.innerHTML = `<div class="md-mermaid-error"><div class="md-mermaid-error-title">Mermaid 加载失败</div><pre>${escapeHtml(String(e?.message || e))}</pre></div>`;
    }
    return;
  }

  for (const block of blocks) {
    const raw = decodeURIComponent(block.dataset.mermaidCode || "");
    if (!raw) {
      block.innerHTML = '<div class="md-mermaid-error">Mermaid 空代码块</div>';
      continue;
    }
    const { candidates, frontMatter } = getMermaidRenderCandidates(raw);
    const cacheKey = candidates[0] || raw;
    const cache = mermaidCache.value.get(cacheKey);
    if (cache) {
      block.innerHTML = cache;
      continue;
    }

    let rendered = "";
    let renderedOk = false;
    let lastError = null;
    for (const candidate of candidates) {
      if (!candidate) continue;
      const cacheCandidate = mermaidCache.value.get(candidate);
      if (cacheCandidate) {
        rendered = cacheCandidate;
        renderedOk = true;
        break;
      }
      try {
        const { svg } = await mermaidLib.render(
          `md-editor-mermaid-${Date.now()}-${Math.random().toString(16).slice(2)}`,
          candidate,
        );
        rendered = frontMatter.title ? `<div class=\"md-mermaid-title\">${escapeHtml(frontMatter.title)}</div>${svg}` : svg;
        renderedOk = true;
        mermaidCache.value.set(candidate, rendered);
        break;
      } catch (e) {
        lastError = e;
      }
    }
    if (renderedOk) {
      block.innerHTML = rendered;
      continue;
    }
    const errorText = String(lastError?.message || lastError || "未知语法错误")
      .replace(/\s+/g, " ")
      .trim();
    const msg = `<div class="md-mermaid-error-title">Mermaid 图表暂时无法渲染</div><div class="md-mermaid-error-detail">${escapeHtml(errorText || "未知语法错误")}</div><pre>${escapeHtml(raw)}</pre>`;
    mermaidCache.value.set(cacheKey, `<div class="md-mermaid-error">${msg}</div>`);
    block.innerHTML = `<div class="md-mermaid-error">${msg}</div>`;
  }
}

function jumpToToc(id) {
  if (!id) return;
  const heading = tocItems.value.find((item) => item.id === id);
  if (mode.value === "edit" && heading && sourceRef.value) {
    const nextPos = Math.max(0, Number(heading.charIndex || 0));
    const totalLines = Math.max((source.value || "").split(/\n/).length, 1);
    const ratioLine = totalLines <= 1 ? 0 : Math.min(Math.max((heading.line || 0) / (totalLines - 1), 0), 1);
    const sourceEl = sourceRef.value;
    sourceEl.focus();
    sourceEl.setSelectionRange(nextPos, nextPos);
    sourceEl.scrollTop = (sourceEl.scrollHeight - sourceEl.clientHeight) * ratioLine;
    syncSourceScrollToPreview();
    return;
  }
  if (!previewRef.value) return;
  const target = previewRef.value.querySelector(`#${CSS.escape(id)}`);
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
}

function estimateCursorByDomPosition(event) {
  const target = event.target instanceof Element ? event.target : null;
  const heading = target ? target.closest("h1, h2, h3, h4, h5, h6") : null;
  if (heading?.id) {
    const item = tocItems.value.find((x) => x.id === heading.id);
    if (item) return Math.max(0, Number(item.charIndex || 0));
  }
  const previewEl = previewRef.value;
  if (!previewEl) return 0;
  const rect = previewEl.getBoundingClientRect();
  const clientY = event.clientY || 0;
  const ratio = clamp01((clientY - rect.top + previewEl.scrollTop) / Math.max(previewEl.scrollHeight, 1));
  const lines = String(source.value || "").replace(/\r\n/g, "\n").split("\n");
  const lineIndex = Math.floor(ratio * Math.max(lines.length - 1, 0));
  let pos = 0;
  for (let i = 0; i < Math.min(lineIndex, lines.length); i++) pos += lines[i].length + 1;
  return Math.min(pos, source.value?.length || 0);
}

function handlePreviewDoubleClick(event) {
  if (mode.value !== "read" || !isMarkdown.value) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest("a, .md-mermaid")) return;
  event.preventDefault();
  const cursor = estimateCursorByDomPosition(event);
  const normalizedCursor = clamp01Pos(cursor);
  pendingSaveReturnCursor.value = normalizedCursor;
  setMode("edit", {
    cursor: normalizedCursor,
    editScrollRatio: getSourceLineRatioByCursor(normalizedCursor),
  });
}

function handlePreviewClick(event) {
  const target = event.target instanceof Element ? event.target : null;
  if (openDiagram(target)) {
    event.preventDefault();
    return;
  }
  const a = target ? target.closest("a") : null;
  const heading = !a ? (target ? target.closest("h1, h2, h3, h4, h5, h6") : null) : null;
  if (heading?.id) {
    jumpToToc(heading.id);
    return;
  }
  if (!a) return;
  const href = a.getAttribute("href") || "";
  if (a.dataset.mdAnchor !== undefined) {
    event.preventDefault();
    const anchor = String(a.dataset.mdAnchor || "").trim();
    if (!anchor || !previewRef.value) return;
    const el = previewRef.value.querySelector(`#${CSS.escape(anchor)}`);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }
  if (a.dataset.mdFile) {
    event.preventDefault();
    const nextPath = String(a.dataset.mdFile || "").trim();
    const nextRoot = String(a.dataset.mdRoot || fileRoot.value).trim();
    if (!nextPath || !nextRoot) return;
    if (nextPath === filePath.value && nextRoot === fileRoot.value) return;
    selectFile({ path: nextPath }, nextRoot);
    return;
  }
  if (a.dataset.mdDisabled) {
    event.preventDefault();
    return;
  }
  if (/^#/.test(href)) return;
  if (isExternalHref(href)) return;
  event.preventDefault();
}

let fileRead = 0;
async function loadFile() {
  const read = ++fileRead;
  if (!topicId.value || !filePath.value) {
    loadError.value = "请从详情页选择一个 markdown 文件打开";
    return;
  }
  pendingSaveReturnCursor.value = 0;
  editReturnCursor.value = 0;
  editReturnScrollRatio.value = 0;
  loading.value = true;
  mode.value = "read";
  showSource.value = false;
  fileConflict.value = false;
  latestVersion.value = null;
  saveError.value = "";
  saveNotice.value = "";
  loadError.value = "";
  sourceMeta.value = null;
  source.value = "";
  try {
    const data = await getTopicFileContent(topicId.value, filePath.value, fileRoot.value);
    if (read !== fileRead) return;
    sourceMeta.value = data;
    source.value = data.content || "";
    modifiedAt.value = data.modifiedAt || data.mtime || null;
    mermaidCache.value = new Map();
    if (isMarkdown.value) renderMarkdown(source.value);
    else {
      renderedHtml.value = `<pre>${escapeHtml(source.value)}</pre>`;
      tocItems.value = [];
    }
    clearHistories();
    if (!(data.isMarkdown ?? data.markdown)) {
      mode.value = "read";
      sourceRef.value?.blur();
    }
    if (mode.value === "read") nextTick(() => movePreviewToCursor(editReturnCursor.value || 0));
  } catch (e) {
    if (read !== fileRead) return;
    loadError.value = e.message;
    sourceMeta.value = null;
    source.value = "";
    renderedHtml.value = "";
    tocItems.value = [];
  } finally {
    if (read === fileRead) loading.value = false;
  }
}

function flattenFiles(nodes) {
  return (Array.isArray(nodes) ? nodes : []).flatMap((node) => {
    if (!node) return [];
    if (node.isDir) {
      return flattenFiles(node.children);
    }
    const path = String(node.path || node.label || "");
    return path ? [{ ...node, path }] : [];
  });
}

async function loadFileTree() {
  if (!topicId.value) return;
  fileTreeLoading.value = true; fileTreeError.value = "";
  try {
    const data = await getTopicFiles(topicId.value);
    const shouldStripOutputPrefix = data?.outputRoot?.sameAsTopic === true;
    const normalizeNodes = (nodes, { stripTopicPrefix } = {}) =>
      (nodes || []).map((item) => {
        const nextPath = normalizeFileNodePath(item?.path, { stripTopicPrefix });
        if (!nextPath) return { ...item, path: "" };
        return { ...item, path: nextPath };
      });
    outputTree.value = data.outputTree || [];
    const rawTopic = dedupeNodesByPath(normalizeNodes(flattenFiles(data.topicTree), { stripTopicPrefix: false }));
    const rawOutput = dedupeNodesByPath(normalizeNodes(flattenFiles(data.outputTree), { stripTopicPrefix: shouldStripOutputPrefix }));
    const foundationFiles = rawTopic.filter((item) => isTopicAnchorFile(item));
    const foundationPaths = new Set(foundationFiles.map((item) => normalizeFilePathValue(item.path)));
    const outputCandidates = [...rawOutput, ...rawTopic.filter((item) => !foundationPaths.has(normalizeFilePathValue(item.path)))];
    topicFiles.value = foundationFiles;
    outputFiles.value = dedupeNodesByPath(outputCandidates).filter((item) => !isTopicAnchorFile(item));
  } catch (e) { fileTreeError.value = e?.message || "文件树加载失败"; }
  finally { fileTreeLoading.value = false; }
}

function isSelectedFile(file, root) { return filePath.value === file.path && fileRoot.value === root; }
async function selectFile(file, root) {
  if (!file?.path || isSelectedFile(file, root) || loading.value) return;
  const path = normalizeEditorPath(file.path, { topicId: topicId.value });
  if (!path) return;
  await router.push({ query: { ...route.query, path, root } });
}

async function askUnsaved() {
  try {
    await ElMessageBox.confirm("有未保存的修改。保存成功后才会离开当前编辑。", "未保存的修改", {
      confirmButtonText:"保存并继续", cancelButtonText:"放弃修改",
      distinguishCancelAndClose:true, closeOnClickModal:false, type:"warning",
    });
    return "save";
  } catch (error) { return error === "cancel" ? "discard" : "stay"; }
}

async function confirmNavigation() {
  if (navigating) return false;
  navigating = true;
  try {
    return await confirmDocumentNavigation({ busy:saving.value || checkingVersion.value,
      dirty:dirty.value, confirm:askUnsaved, save:saveFile, isDirty:()=>dirty.value });
  } finally { navigating = false; }
}

onBeforeRouteLeave(confirmNavigation);
onBeforeRouteUpdate((to,from) => {
  const identity = r => {
    const id = String(r.params.id || "");
    return [id, normalizeEditorPath(String(r.query.path || ""), { topicId:id }), r.query.root === "output"];
  };
  return identity(to).every((v,i) => v === identity(from)[i]) || confirmNavigation();
});

function beforeUnload(event) {
  if (dirty.value || saving.value) { event.preventDefault(); event.returnValue = ""; }
}

async function finishEdit() {
  if (!await confirmNavigation()) return;
  if (dirty.value) {
    source.value = String(sourceMeta.value?.content ?? "");
    clearHistories();
  }
  setMode("read", { cursor:lastSourceCursor.value, previewScrollRatio:lastSourceScrollRatio.value });
}

async function saveFile() {
  if (!dirty.value || !canEdit.value || saving.value || fileConflict.value) return {status:"blocked"};
  if (new TextEncoder().encode(source.value).length > 512 * 1024) {
    saveError.value = "当前正文超过 512 KB 的编辑上限，未写入源文件。";
    return {status:"blocked"};
  }
  saving.value = true;
  saveError.value = ""; saveNotice.value = "";
  try {
    const outcome = await writeDocumentSnapshot({
      content:source.value, version:modifiedAt.value,
      write:(content,version)=>saveTopicFileContent(topicId.value,filePath.value,content,fileRoot.value,version),
    });
    if (outcome.status === "saved") {
      const result = outcome.value;
      sourceMeta.value = { ...sourceMeta.value, ...result, content:outcome.content };
      modifiedAt.value = result.modifiedAt ?? result.mtime ?? null;
      saveNotice.value = dirty.value ? "前一版已保存，之后输入的内容还未保存。" : "已保存到源文件。";
    } else if (outcome.status === "conflict") {
      fileConflict.value = true;
      latestVersion.value = null;
    } else {
      saveError.value = "保存未确认，当前编辑已保留。请重试。";
    }
    return outcome;
  } finally { saving.value = false; }
}

async function compareVersion() {
  if (checkingVersion.value || saving.value) return;
  checkingVersion.value = true;
  latestVersion.value = null;
  saveError.value = "";
  try {
    const version = await getTopicFileContent(topicId.value,filePath.value,fileRoot.value);
    if (typeof version.content !== "string" || (version.modifiedAt ?? version.mtime) == null) throw new Error("no revision");
    latestVersion.value = version;
  } catch { saveError.value = "无法读取最新版本，你的编辑仍保留。"; }
  finally { checkingVersion.value = false; }
}

function useLatestVersion() {
  if (!latestVersion.value || checkingVersion.value) return;
  sourceMeta.value = latestVersion.value;
  modifiedAt.value = latestVersion.value.modifiedAt ?? latestVersion.value.mtime;
  latestVersion.value = null;
  fileConflict.value = false;
  saveNotice.value = "已更新保存基准，编辑区的文字没有被覆盖。";
}
function handleSaveShortcut(event) {
  if (mode.value === "edit" && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault(); void saveFile();
  }
}

function goBack() {
  if (!topicId.value) return;
  router.push(`/pack/topics/${encodeURIComponent(topicId.value)}`);
}

watch(
  () => [topicId.value, filePath.value, fileRoot.value],
  () => {
    if (!topicId.value || !filePath.value) {
      loadError.value = "缺少 filePath 参数";
      return;
    }
    loadFile();
  },
  { immediate: true },
);

watch(source, (val) => {
  if (!isMarkdown.value) {
    renderedHtml.value = val ? `<pre>${escapeHtml(val)}</pre>` : "";
    tocItems.value = [];
    return;
  }
  renderMarkdown(val);
}, { flush: "post" });

watch(mode, () => {
  nextTick(() => {
    if (!previewRef.value || !isMarkdown.value) return;
    syncTocAndMermaid(tocItems.value);
  });
});

watch(topicId, loadFileTree);
watch(showSource, (value) => {
  if (!value && isMarkdown.value) nextTick(() => syncTocAndMermaid(tocItems.value));
});
onMounted(() => {
  loadFileTree();
  window.addEventListener("beforeunload",beforeUnload);
  window.addEventListener("keydown",handleSaveShortcut);
});
onBeforeUnmount(() => {
  ++fileRead;
  window.removeEventListener("beforeunload",beforeUnload);
  window.removeEventListener("keydown",handleSaveShortcut);
});
</script>

<style scoped>
.tme-preview :deep(.md-mermaid[role="button"]) { cursor: zoom-in; }
.tme-preview :deep(.md-mermaid:focus-visible) { outline: 2px solid var(--el-color-primary); }
.tme-diagram-toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
.tme-diagram-viewport { height: 75vh; overflow: auto; background: #fff; cursor: grab; touch-action: none; user-select: none; }
.tme-diagram-viewport.is-dragging { cursor: grabbing; }
.tme-diagram-viewport img { display: block; max-width: none; height: auto; }

 .tme-save-status{padding:5px 10px;margin:5px 10px 0;border-radius:6px;background:#fff0eb;color:#842514;font-size:13px}
.tme-save-status.good{background:#e9f7ed;color:#1b6030}
.tme-raw{white-space:pre-wrap;overflow-wrap:anywhere;overflow:auto}
.tme-toc-list button{background:none;border:0;padding:0;color:inherit;text-align:left;font:inherit;cursor:pointer}
.tme-topbar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  padding: 8px 10px;
  border: 1px solid #e4e9f0;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 4px 14px rgba(25, 42, 70, 0.05);
}

.tme-topbar :deep(.el-button) {
  min-width: 34px;
  height: 30px;
  padding: 0 10px;
  border-radius: 7px;
  font-size: 12px;
  font-weight: 600;
}

 .tme-layout {
  --tree:clamp(144px,17vw,222px);--toc:clamp(130px,15vw,204px);
  position:relative;flex:1;display:grid;gap:8px;min-height:0;overflow:hidden;padding:8px;
  grid-template-columns:var(--tree) minmax(0,1fr) var(--toc);
}
.tme-layout.tree-off{--tree:0px}
.tme-layout.toc-off{--toc:0px}
.tme-layout .tme-editor-pane{grid-column:2;grid-row:1}
.tme-layout .tme-toc{grid-column:3;grid-row:1}
.tme-layout .tme-file-tree{grid-column:1;grid-row:1}
.tme-layout .is-collapsed{display:none}
.tme-layout.is-edit .tme-editor-pane{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px}
.tme-layout.is-edit .tme-editor-pane.single-pane{grid-template-columns:minmax(0,1fr)}
.tme-layout.is-read .tme-editor-pane{display:block;overflow:auto;overscroll-behavior:contain}
.tme-editor-pane {
  min-width: 0;
  min-height: 0;
  height: 100%;
}

.tme-layout.is-edit .tme-source,
.tme-layout.is-edit .tme-editor-preview {
  height: 100%;
  min-height: 0;
}

.tme-layout.is-read .tme-editor-pane,
.tme-layout.is-edit .tme-editor-pane,
.tme-editor-preview {
  min-height: 0;
  overflow: hidden;
}

.tme-source,
.tme-editor-preview .tme-preview,
.tme-preview {
  width: 100%;
  min-width: 0;
  min-height: 0;
  height: 100%;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  padding: 16px;
  background: #fff;
  box-shadow: 0 3px 12px rgba(25, 42, 70, 0.04);
  box-sizing: border-box;
}

.tme-preview :deep(h1),
.tme-preview :deep(h2),
.tme-preview :deep(h3),
.tme-preview :deep(h4) {
  color: #1f2937;
  line-height: 1.3;
  letter-spacing: -0.015em;
}

.tme-preview :deep(h1) {
  margin: 0 0 14px;
  padding-bottom: 9px;
  border-bottom: 1px solid #e5eaf0;
  font-size: 23px;
}

.tme-preview :deep(h2) { margin: 24px 0 10px; font-size: 21px; }
.tme-preview :deep(h3) { margin: 18px 0 8px; font-size: 17px; }
.tme-preview :deep(h1:hover),
.tme-preview :deep(h2:hover),
.tme-preview :deep(h3:hover),
.tme-preview :deep(h4:hover),
.tme-preview :deep(h5:hover),
.tme-preview :deep(h6:hover) {
  cursor: pointer;
}
.tme-preview :deep(p),
.tme-preview :deep(li) { line-height: 1.65; }

.tme-source {
  width: 100%;
  min-height: 0;
  height: 100%;
  overflow: auto;
  resize: none;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New",
    monospace;
  font-size: 13px;
  line-height: 1.55;
  color: #253246;
}

.tme-editor-preview {
  min-width: 0;
  display: grid;
  grid-template-rows: auto 1fr;
  gap: 8px;
}

.tme-preview-title {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.tme-preview {
  overflow: auto;
  min-height: 0;
  background: #fff;
  color: var(--el-text-color-primary);
}

.tme-preview :deep(pre) {
  padding: 12px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  overflow: auto;
}

.tme-preview :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 12px 0;
}

.tme-preview :deep(table th),
.tme-preview :deep(table td) {
  border: 1px solid var(--el-border-color);
  padding: 6px 8px;
}

.tme-toc {
  width: 100%;
  min-width: 0;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  box-sizing: border-box;
  background: #fff;
  padding: 10px 0 10px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  position: relative;
  overflow: visible;
  transition: width 0.2s ease;
  overflow: hidden;
}

.tme-toc.is-collapsed {
  width: 0px;
  min-width: 0px;
  max-width: 0px;
  padding: 0;
  border: 1px solid transparent;
  background: transparent;
  border-radius: 0;
  overflow: visible;
}

.tme-toc.is-open {
  position: relative;
  border-radius: 12px;
  background: #fff;
  overflow: auto;
}

.tme-toc-title {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-bottom: 8px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 8px;
}

.tme-toc-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 6px;
  font-size: 12px;
}

.tme-toc-list li {
  cursor: pointer;
  color: var(--el-text-color-regular);
  border-radius: 4px;
  padding: 4px 6px;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
}

.tme-toc-list li:hover {
  background: var(--el-fill-color-light);
}

.tme-toc-open-btn {
  border: 1px solid var(--el-border-color-lighter);
  width: 24px;
  height: 54px;
  border-radius: 8px 0 0 8px;
  border-right: none;
  cursor: pointer;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
  font-size: 14px;
  line-height: 1;
  position: absolute;
  top: 50%;
  left: -24px;
  transform: translateY(-50%);
  padding: 0;
}

.tme-toc-open-btn:hover {
  color: #2563eb;
  border-color: #93c5fd;
  background: #eff6ff;
}

.md-mermaid-error-title {
  color: #b02f2f;
  font-size: 12px;
  margin-bottom: 6px;
}

.md-mermaid-error,
.md-mermaid-error pre {
  color: #b02f2f;
  font-size: 12px;
}

.md-mermaid-title {
  font-weight: 600;
  color: var(--el-text-color-primary);
  margin: 2px 0 8px 0;
  font-size: 14px;
}

.tme-file-tree {
  width: 100%;
  min-width: 0;
  background: #fff;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  padding: 10px 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow: hidden;
  box-sizing: border-box;
  transition: width 0.2s ease;
}

.tme-file-tree.is-collapsed {
  width: 0px;
  min-width: 0px;
  max-width: 0px;
  padding: 0;
  border: 1px solid transparent;
  background: transparent;
  border-radius: 0;
  position: relative;
  overflow: visible;
}

.tme-file-tree.is-open {
  position: relative;
  border-radius: 12px;
  background: #fff;
}

.tme-tree-content {
  min-height: 0;
  height: 100%;
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.tme-tree-open-btn {
  border: 1px solid var(--el-border-color-lighter);
  width: 24px;
  height: 54px;
  border-radius: 0 8px 8px 0;
  border-left: none;
  cursor: pointer;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
  font-size: 14px;
  line-height: 1;
  position: absolute;
  top: 50%;
  right: -24px;
  transform: translateY(-50%);
  padding: 0;
}

.tme-tree-open-btn:hover {
  color: #2563eb;
  border-color: #93c5fd;
  background: #eff6ff;
}

.tme-tree-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 8px 4px;
  color: var(--el-text-color-regular);
  font-size: 12px;
  border-bottom: 1px solid var(--el-border-color-extra-light);
  margin-bottom: 2px;
}

.tme-tree-group {
  display: grid;
  gap: 4px;
}

.tme-tree-content :deep(.el-tree) {
  min-width: max-content;
}

.tme-tree-node {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-right: 8px;
  font-size: 12px;
}

.tme-tree-node.is-selected {
  color: var(--el-color-primary);
  font-weight: 600;
}

.tme-tree-group-title {
  padding: 4px 8px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.tme-file-item {
  height: 34px;
  display: grid;
  grid-template-columns: 20px 1fr 36px;
  align-items: center;
  gap: 6px;
  width: 100%;
  border: 1px solid transparent;
  border-radius: 8px;
  padding: 0 8px;
  margin: 0;
  color: var(--el-text-color-regular);
  background: transparent;
  cursor: pointer;
  transition: all 0.15s ease;
}

.tme-file-item:hover {
  background: var(--el-fill-color-light);
}

.tme-file-item.is-selected {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-4);
  color: var(--el-color-primary);
  font-weight: 600;
}

.tme-file-icon {
  font-size: 14px;
  line-height: 1;
}

.tme-file-label {
  min-width: 0;
  text-align: left;
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  font-size: 12px;
}

.tme-file-type {
  text-align: right;
  font-size: 10px;
  color: var(--el-text-color-secondary);
}

@media(max-width:800px){
 .tme-layout{display:flex;flex-direction:column;overflow:auto}
 .tme-layout .tme-file-tree.is-open,.tme-layout .tme-toc.is-open{max-height:22dvh;max-width:none;width:100%;min-height:64px;overflow:auto;flex:none}
 .tme-editor-pane{flex:1;min-height:230px}
 .tme-layout.is-edit .tme-editor-pane{grid-template-columns:minmax(0,1fr);grid-template-rows: minmax(140px,3fr) minmax(90px,2fr)}
 .tme-layout.is-edit .tme-editor-pane.single-pane{grid-template-rows:1fr}
}
</style>
