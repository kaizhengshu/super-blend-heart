<template>
  <div class="topic-files-panel">
    <div class="topic-files-workspace">
      <aside class="topic-nav-pane">
        <section class="topic-nav-block topic-nav-seed">
          <header class="topic-nav-head">
            <span class="topic-nav-title">开题 · 底座</span>
            <span class="topic-nav-badge">固定</span>
          </header>
          <p class="topic-nav-desc">续跑与开题 SSOT，始终位于题目录根</p>
          <ul class="topic-seed-list">
            <li
              v-for="item in seedFiles"
              :key="item.path"
              :class="['topic-seed-item', { active: selectedPath === item.path }]"
              @click="selectFile(item.path, 'topic')"
            >
              <span class="seed-icon">{{ item.icon }}</span>
              <span class="seed-body">
                <span class="seed-name">{{ item.name }}</span>
                <span class="seed-desc">{{ item.desc }}</span>
              </span>
              <el-tag size="small" :type="item.tagType">{{ item.role }}</el-tag>
            </li>
          </ul>
        </section>

        <section class="topic-nav-block topic-nav-artifacts">
          <header class="topic-nav-head">
            <span class="topic-nav-title">Pack 产出</span>
            <span class="topic-nav-count">{{ artifactCount }} 个</span>
          </header>
          <p v-if="sameAsTopic" class="topic-nav-desc">与开题目录同路径 · 下列为 Pack 写入的规格 / 计划 / 文档</p>
          <p v-else class="topic-nav-desc mono">题目录：{{ outputRootRel }}<br>含题目录外产物，按实际位置展示</p>
          <el-tree
            v-if="artifactTree.length"
            ref="treeRef"
            class="artifact-tree"
            :data="artifactTree"
            node-key="path"
            :props="treeProps"
            highlight-current
            :default-expanded-keys="defaultExpandedKeys"
            @node-click="onTreeClick"
          >
            <template #default="{ data }">
              <span class="tree-node">
                <span class="tree-name" :title="data.absolutePath">
                  <span :class="isDir(data) ? 'tree-dir' : 'tree-file'">{{ data.label }}</span>
                  <small v-if="duplicateParentLabels.has(data.path)" class="tree-parent">{{ duplicateParentLabels.get(data.path) }}</small>
                </span>
                <el-tag v-if="data.misplaced" size="small" type="warning">目录外</el-tag>
                <el-tag v-if="data.missing" size="small" type="danger">文件缺失</el-tag>
                <el-tag v-if="!isDir(data) && fileRole(data.path)" size="small" :type="roleTagType(data.path)" class="role-tag">
                  {{ fileRole(data.path) }}
                </el-tag>
              </span>
            </template>
          </el-tree>
          <el-empty v-else description="暂无 Pack 产出" :image-size="56" />
        </section>
      </aside>

      <main class="topic-preview-pane">
        <header v-if="selectedPath" class="preview-breadcrumb">
          <span class="preview-zone">{{ previewZone }}</span>
          <span class="preview-sep">›</span>
          <code class="preview-path">{{ preview?.absolutePath || selectedPath }}</code>
          <span class="preview-actions">
            <el-button size="small" @click="openSelectedFolder">打开文件夹</el-button>
            <el-button v-if="preview?.isMarkdown || preview?.markdown" size="small" type="primary" @click="openEditor">
              大窗查看编辑
            </el-button>
          </span>
        </header>

        <template v-if="previewLoading">
          <div class="preview-loading">加载中…</div>
        </template>
        <template v-else-if="previewError">
          <el-alert type="warning" :title="previewError" show-icon :closable="false" />
        </template>
        <template v-else-if="preview">
          <iframe
            v-if="preview.isHtml"
            class="html-preview"
            :srcdoc="preview.content || ''"
            sandbox
            referrerpolicy="no-referrer"
            title="HTML 文件预览"
          ></iframe>
          <div v-else-if="preview.isMarkdown || preview.markdown" ref="previewPanel" class="md-preview" v-html="renderedHtml"></div>
          <pre v-else class="text-preview">{{ preview.content }}</pre>
        </template>
        <el-empty v-else description="点击左侧文件预览" :image-size="80" />
      </main>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, nextTick } from "vue";
import { marked } from "marked";
import { useRouter } from "vue-router";
import { getTopicFiles, getTopicFileContent, openTopicFileFolder } from "../api.js";

const SEED_PATHS = new Set(["task-topic.md", "topic-progress.md"]);

const seedFiles = [
  {
    path: "topic-progress.md",
    name: "topic-progress.md",
    desc: "续跑账本 · summary / next",
    role: "账本",
    tagType: "warning",
    icon: "📒",
  },
  {
    path: "task-topic.md",
    name: "task-topic.md",
    desc: "开题契约 · pack / 系统",
    role: "契约",
    tagType: "danger",
    icon: "📋",
  },
];

const props = defineProps({
  topicId: { type: String, required: true },
  topicDir: { type: String, default: "" },
});

const loading = ref(true);
const topicTree = ref([]);
const outputTree = ref([]);
const outputRootRel = ref("");
const sameAsTopic = ref(true);
const selectedPath = ref("");
const selectedRoot = ref("topic");
const preview = ref(null);
const previewLoading = ref(false);
const previewError = ref("");
const treeRef = ref(null);
const previewPanel = ref(null);
const router = useRouter();
const mermaidRenderCache = ref(new Map());
const markdownRenderer = new marked.Renderer();

const renderer = markdownRenderer;

function escapeHtml(value) {
  const s = String(value || "");
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

renderer.code = function (code, language = "", escaped = false) {
  const isObj = code && typeof code === "object";
  const text = isObj ? String(code.text || "") : String(code || "");
  const lang = isObj ? String(code.lang || language || "") : String(language || "");
  if ((lang || "").toLowerCase() === "mermaid") {
    return `<pre class="md-mermaid" data-mermaid-code="${encodeURIComponent(text)}"></pre>`;
  }
  const safe = escaped ? text : escapeHtml(text);
  return `<pre><code>${safe}</code></pre>`;
};

const treeProps = { label: "label", children: "children" };

const artifactTree = computed(() => {
  const sourceTree = outputTree.value?.length ? outputTree.value : topicTree.value;
  return splitArtifacts(sourceTree);
});

const artifactCount = computed(() => countFiles(artifactTree.value));

const duplicateParentLabels = computed(() => {
  const groups = new Map();
  function visit(nodes) {
    for (const node of nodes || []) {
      if (isDir(node)) visit(node.children);
      else if (node.misplaced && node.absolutePath) {
        const group = groups.get(node.label) || [];
        group.push(node);
        groups.set(node.label, group);
      }
    }
  }
  visit(artifactTree.value);
  const labels = new Map();
  for (const nodes of groups.values()) {
    if (nodes.length < 2) continue;
    const parents = nodes.map(node => node.absolutePath.replaceAll('\\', '/').split('/').slice(0, -1));
    for (let i = 0; i < nodes.length; i++) {
      let depth = 1;
      while (depth < parents[i].length && parents.some((p, j) => j !== i && p.slice(-depth).join('/') === parents[i].slice(-depth).join('/'))) depth++;
      labels.set(nodes[i].path, parents[i].slice(-depth).join('/'));
    }
  }
  return labels;
});

const previewZone = computed(() =>
  SEED_PATHS.has(selectedPath.value) ? "开题 · 底座" : "Pack 产出",
);

const renderedHtml = computed(() => {
  if (!(preview.value?.isMarkdown || preview.value?.markdown)) return "";
  return marked.parse(preview.value.content || "", { gfm: true, breaks: true, renderer });
});

async function renderMermaid() {
  if (!previewPanel.value) return;
  const blocks = Array.from(previewPanel.value.querySelectorAll("pre.md-mermaid"));
  if (!blocks.length) return;

  const nodes = blocks;
  let mermaidLib = null;
  try {
    const mod = await import("mermaid");
    mermaidLib = mod.default || mod;
  } catch (e) {
    for (const block of nodes) {
      block.innerHTML = `<div class="mermaid-error">未加载 mermaid：${escapeHtml(e.message)}</div>`;
      block.classList.add("mermaid-broken");
    }
    return;
  }

  if (!mermaidLib.config) {
    mermaidLib.initialize({ startOnLoad: false, securityLevel: "loose" });
  }

  for (const block of nodes) {
    const raw = decodeURIComponent(block.dataset.mermaidCode || "");
    const cache = mermaidRenderCache.value.get(raw);
    if (cache) {
      block.classList.remove("mermaid-error");
      block.innerHTML = cache;
      continue;
    }
    try {
      const { svg } = await mermaidLib.render(`bh-mermaid-${Date.now()}-${Math.random().toString(16).slice(2)}`, raw);
      mermaidRenderCache.value.set(raw, svg);
      block.classList.remove("mermaid-error");
      block.innerHTML = svg;
    } catch (err) {
      const msg = `<div class="mermaid-error-title">Mermaid 渲染失败</div><pre>${escapeHtml(String(err?.message || err))}</pre>`;
      mermaidRenderCache.value.set(raw, msg);
      block.classList.add("mermaid-error");
      block.innerHTML = msg;
    }
  }
}

function splitArtifacts(nodes) {
  const out = [];
  for (const n of nodes || []) {
    if (!isDir(n) && SEED_PATHS.has(n.path)) continue;
    if (isDir(n)) {
      const children = splitArtifacts(n.children);
      out.push({ ...n, children });
    } else {
      out.push(n);
    }
  }
  return out;
}

function countFiles(nodes) {
  let n = 0;
  for (const node of nodes || []) {
    if (isDir(node)) n += countFiles(node.children);
    else n += 1;
  }
  return n;
}

function collectFolderPaths(nodes, acc = []) {
  for (const n of nodes || []) {
    if (isDir(n) && n.path) {
      acc.push(n.path);
      collectFolderPaths(n.children, acc);
    }
  }
  return acc;
}

function findTopicProgressPath(nodes) {
  for (const n of nodes || []) {
    if (!isDir(n) && n.path?.endsWith("topic-progress.md")) return n.path;
    if (isDir(n) && n.children?.length) {
      const p = findTopicProgressPath(n.children);
      if (p) return p;
    }
  }
  return null;
}

function fileRole(path) {
  if (!path || !path.endsWith(".md")) return "";
  const base = path.split("/").pop();
  if (base === "task-topic.md") return "契约";
  if (base === "topic-progress.md") return "账本";
  if (base.startsWith("plan")) return "计划";
  if (path.includes("specs/")) return "规格";
  return "产出";
}

function roleTagType(path) {
  const r = fileRole(path);
  if (r === "契约") return "danger";
  if (r === "账本") return "warning";
  if (r === "计划") return "success";
  return "info";
}

async function loadTrees() {
  loading.value = true;
  try {
    const data = await getTopicFiles(props.topicId);
    topicTree.value = data.topicTree || [];
    outputTree.value = data.outputTree || [];
    outputRootRel.value = data.outputRoot?.rel || "";
    sameAsTopic.value = data.outputRoot?.sameAsTopic !== false;
    if (!selectedPath.value) {
      const def = findTopicProgressPath(topicTree.value) || "topic-progress.md";
      // 文件树先完成展示，首次预览独立加载，避免预览/Mermaid 异常遮住整页。
      loading.value = false;
      selectFile(def, "topic").catch((e) => {
        previewError.value = e?.message || "文件预览加载失败";
      });
      return;
    }
  } catch (e) {
    previewError.value = e.message;
  } finally {
    loading.value = false;
  }
}

async function loadPreview(path, root = selectedRoot.value) {
  if (!path) return;
  previewLoading.value = true;
  previewError.value = "";
  preview.value = null;
  mermaidRenderCache.value.clear();
  try {
    preview.value = await getTopicFileContent(props.topicId, path, root);
    // v-if 在 loading 期间不会挂载预览节点；先结束 loading 再等 DOM 更新。
    previewLoading.value = false;
    await nextTick();
    await renderMermaid();
  } catch (e) {
    previewError.value = e.message;
  } finally {
    previewLoading.value = false;
  }
}

async function selectFile(path, root = "topic") {
  selectedPath.value = path;
  selectedRoot.value = root;
  await loadPreview(path, root);
  await nextTick();
  if (!SEED_PATHS.has(path)) treeRef.value?.setCurrentKey(path);
}

function onTreeClick(data) {
  if (isDir(data)) return;
  selectFile(data.path, sameAsTopic.value ? "topic" : "output");
}

function isDir(data) {
  return data.isDir === true || data.type === "dir";
}

function openSelectedFolder() {
  if (!selectedPath.value) return;
  openTopicFileFolder(props.topicId, selectedPath.value, selectedRoot.value)
    .then(() => {
      ElMessage.success("已请求打开文件所在目录");
    })
    .catch((err) => {
      ElMessage.error(err?.message || "打开文件夹失败");
    });
}

function openEditor() {
  if (!(preview.value?.isMarkdown || preview.value?.markdown) || !selectedPath.value) return;
  const target = router.resolve({
    path: `/pack/topics/${encodeURIComponent(props.topicId)}/editor`,
    query: { path: selectedPath.value, root: selectedRoot.value },
  });
  const popup = window.open(target.href, "_blank");
  if (!popup) {
    window.location.href = target.href;
  }
}

const defaultExpandedKeys = computed(() => collectFolderPaths(artifactTree.value));


watch(
  () => props.topicId,
  () => {
    selectedPath.value = "";
    preview.value = null;
    selectedRoot.value = "topic";
    loadTrees();
  },
);

onMounted(loadTrees);

defineExpose({ selectFile });
</script>

<style scoped>
.topic-files-panel {
  min-height: 420px;
}

.topic-files-workspace {
  display: grid;
  grid-template-columns: minmax(240px, 300px) 1fr;
  gap: 0;
  min-height: 400px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  overflow: hidden;
}

.topic-nav-pane {
  display: flex;
  flex-direction: column;
  background: var(--el-fill-color-lighter);
  border-right: 1px solid var(--el-border-color-lighter);
  overflow: auto;
  max-height: 560px;
}

.topic-nav-block {
  padding: 12px 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.topic-nav-block:last-child {
  border-bottom: none;
  flex: 1;
}

.topic-nav-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}

.topic-nav-title {
  font-size: 13px;
  font-weight: 600;
}

.topic-nav-badge,
.topic-nav-count {
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--el-fill-color);
  color: var(--el-text-color-secondary);
}

.topic-nav-desc {
  margin: 0 0 10px;
  font-size: 11px;
  line-height: 1.45;
  color: var(--el-text-color-secondary);
}

.topic-nav-desc.mono {
  font-family: ui-monospace, monospace;
  word-break: break-all;
}

.topic-seed-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.topic-seed-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px 10px;
  margin-bottom: 4px;
  border-radius: 6px;
  border: 1px solid transparent;
  cursor: pointer;
  transition: background 0.12s;
}

.topic-seed-item:hover {
  background: var(--el-fill-color);
}

.topic-seed-item.active {
  background: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-7);
}

.seed-icon {
  font-size: 16px;
  line-height: 1.2;
}

.seed-body {
  flex: 1;
  min-width: 0;
}

.seed-name {
  display: block;
  font-family: ui-monospace, monospace;
  font-size: 12px;
  font-weight: 500;
}

.seed-desc {
  display: block;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  margin-top: 2px;
}

.artifact-tree {
  background: transparent;
  --el-tree-node-hover-bg-color: var(--el-fill-color);
}

.tree-node {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
}

.artifact-tree :deep(.el-tree-node__content) {
  height: auto;
  min-height: 28px;
}

.tree-name {
  display: flex;
  flex-direction: column;
  padding: 3px 0;
}

.tree-parent {
  color: var(--el-text-color-secondary);
  font-size: 11px;
  line-height: 1.4;
}

.tree-dir {
  font-weight: 500;
}

.role-tag {
  transform: scale(0.85);
}

.topic-preview-pane {
  padding: 16px 18px;
  overflow: auto;
  max-height: 560px;
  background: var(--el-bg-color);
  min-width: 0;
}

.preview-breadcrumb {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 14px;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  font-size: 12px;
}

.preview-zone {
  color: var(--el-text-color-secondary);
}

.preview-sep {
  color: var(--el-text-color-placeholder);
}

.preview-path {
  font-size: 12px;
  color: var(--el-color-primary);
  overflow-wrap: anywhere;
}

.preview-actions {
  margin-left: auto;
  display: inline-flex;
  gap: 8px;
}

.preview-loading {
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.text-preview {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
}

.html-preview {
  display: block;
  width: 100%;
  min-height: 520px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: #fff;
}

.md-preview {
  position: relative;
  overflow: hidden;
}

.md-preview :deep(h1),
.md-preview :deep(h2),
.md-preview :deep(h3) {
  margin-top: 1em;
  margin-bottom: 0.5em;
}

.md-preview :deep(p),
.md-preview :deep(li) {
  line-height: 1.6;
}

.md-preview :deep(pre) {
  padding: 12px;
  background: var(--el-fill-color-light);
  border-radius: 4px;
  overflow: auto;
}

.md-mermaid {
  position: relative;
  min-height: 60px;
  margin: 12px 0;
}

.md-mermaid :deep(.mermaid-error-title) {
  margin-bottom: 6px;
}

.mermaid-error {
  padding: 8px 10px;
  background: #fff2f0;
  color: #b02f2f;
  border-radius: 6px;
  font-size: 12px;
}

@media (max-width: 768px) {
  .topic-files-workspace {
    grid-template-columns: 1fr;
  }

  .topic-nav-pane {
    max-height: 280px;
    border-right: none;
    border-bottom: 1px solid var(--el-border-color-lighter);
  }
}
</style>
