<template>
  <div v-loading="loading" class="topic-files-panel">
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
          <p v-else class="topic-nav-desc mono">{{ outputRootRel }}</p>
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
                <span :class="isDir(data) ? 'tree-dir' : 'tree-file'">{{ data.label }}</span>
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
          <code class="preview-path">{{ selectedPath }}</code>
        </header>

        <template v-if="previewLoading">
          <div class="preview-loading">加载中…</div>
        </template>
        <template v-else-if="previewError">
          <el-alert type="warning" :title="previewError" show-icon :closable="false" />
        </template>
        <template v-else-if="preview">
          <TopicProgressView
            v-if="isTopicProgress"
            :content="preview.content"
            :topic-id="topicId"
            :artifact-paths="artifactPaths"
            @saved="onProgressSaved"
          />
          <div v-else-if="preview.isMarkdown" class="md-preview" v-html="renderedHtml" />
          <pre v-else class="text-preview">{{ preview.content }}</pre>
        </template>
        <el-empty v-else description="点击左侧文件预览" :image-size="80" />
      </main>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { marked } from 'marked'
import { getTopicFiles, getTopicFileContent } from '../api.js'
import TopicProgressView from './TopicProgressView.vue'

const SEED_PATHS = new Set(['task-topic.md', 'topic-progress.md'])

const seedFiles = [
  { path: 'topic-progress.md', name: 'topic-progress.md', desc: '续跑账本 · summary / next', role: '账本', tagType: 'warning', icon: '📒' },
  { path: 'task-topic.md', name: 'task-topic.md', desc: '开题契约 · pack / 系统', role: '契约', tagType: 'danger', icon: '📋' },
]

const props = defineProps({
  topicId: { type: String, required: true },
  topicDir: { type: String, default: "" },
})

const emit = defineEmits(['saved'])

const loading = ref(true)
const topicTree = ref([])
const outputTree = ref([])
const outputRootRel = ref('')
const sameAsTopic = ref(true)
const selectedPath = ref('')
const selectedRoot = ref('topic')
const preview = ref(null)
const previewLoading = ref(false)
const previewError = ref('')
const treeRef = ref(null)

const treeProps = { label: 'label', children: 'children' }

const artifactTree = computed(() => splitArtifacts(topicTree.value))

const artifactCount = computed(() => countFiles(artifactTree.value))

const artifactPaths = computed(() => collectArtifactPaths(artifactTree.value, props.topicDir))

const defaultExpandedKeys = computed(() => collectFolderPaths(artifactTree.value))

const previewZone = computed(() =>
  SEED_PATHS.has(selectedPath.value) ? '开题 · 底座' : 'Pack 产出',
)

const renderedHtml = computed(() => {
  if (!preview.value?.isMarkdown) return ''
  return marked.parse(preview.value.content || '')
})

const isTopicProgress = computed(
  () => selectedPath.value === 'topic-progress.md' || selectedPath.value.endsWith('/topic-progress.md'),
)

function isDir(data) {
  return data.isDir === true || data.type === 'dir'
}

function splitArtifacts(nodes) {
  const out = []
  for (const n of nodes || []) {
    if (!isDir(n) && SEED_PATHS.has(n.path)) continue
    if (isDir(n)) {
      const children = splitArtifacts(n.children)
      out.push({ ...n, children })
    } else {
      out.push(n)
    }
  }
  return out
}

function countFiles(nodes) {
  let n = 0
  for (const node of nodes || []) {
    if (isDir(node)) n += countFiles(node.children)
    else n += 1
  }
  return n
}

function collectFolderPaths(nodes, acc = []) {
  for (const n of nodes || []) {
    if (isDir(n) && n.path) {
      acc.push(n.path)
      collectFolderPaths(n.children, acc)
    }
  }
  return acc
}

function collectArtifactPaths(nodes, topicDir) {
  const rels = []
  function walk(list) {
    for (const n of list || []) {
      if (isDir(n)) walk(n.children)
      else if (n.path && !SEED_PATHS.has(n.path)) rels.push(n.path)
    }
  }
  walk(nodes)
  const base = String(topicDir || "").replace(/\\/g, "/").replace(/\/$/, "")
  if (!base) return rels
  return rels.map((p) => `${base}/${p}`.replace(/\/+/g, "/"))
}

function findTopicProgressPath(nodes) {
  for (const n of nodes || []) {
    if (!isDir(n) && n.path?.endsWith('topic-progress.md')) return n.path
    if (isDir(n) && n.children?.length) {
      const p = findTopicProgressPath(n.children)
      if (p) return p
    }
  }
  return null
}

function fileRole(path) {
  if (!path || !path.endsWith('.md')) return ''
  const base = path.split('/').pop()
  if (base === 'task-topic.md') return '契约'
  if (base === 'topic-progress.md') return '账本'
  if (base.startsWith('plan')) return '计划'
  if (path.includes('specs/')) return '规格'
  return '产出'
}

function roleTagType(path) {
  const r = fileRole(path)
  if (r === '契约') return 'danger'
  if (r === '账本') return 'warning'
  if (r === '计划') return 'success'
  return 'info'
}

async function loadTrees() {
  loading.value = true
  try {
    const data = await getTopicFiles(props.topicId)
    topicTree.value = data.topicTree || []
    outputTree.value = data.outputTree || []
    outputRootRel.value = data.outputRoot?.rel || ''
    sameAsTopic.value = data.outputRoot?.sameAsTopic !== false
    if (!selectedPath.value) {
      const def = findTopicProgressPath(topicTree.value) || 'topic-progress.md'
      await selectFile(def, 'topic')
    }
  } catch (e) {
    previewError.value = e.message
  } finally {
    loading.value = false
  }
}

async function loadPreview(path, root = selectedRoot.value) {
  if (!path) return
  previewLoading.value = true
  previewError.value = ''
  preview.value = null
  try {
    preview.value = await getTopicFileContent(props.topicId, path, root)
  } catch (e) {
    previewError.value = e.message
  } finally {
    previewLoading.value = false
  }
}

async function selectFile(path, root = 'topic') {
  selectedPath.value = path
  selectedRoot.value = root
  await loadPreview(path, root)
  await nextTick()
  if (!SEED_PATHS.has(path)) treeRef.value?.setCurrentKey(path)
}

function onTreeClick(data) {
  if (isDir(data)) return
  selectFile(data.path, sameAsTopic.value ? 'topic' : 'output')
}

async function onProgressSaved() {
  if (selectedPath.value) await loadPreview(selectedPath.value, selectedRoot.value)
  emit('saved')
}

watch(() => props.topicId, () => {
  selectedPath.value = ''
  preview.value = null
  selectedRoot.value = 'topic'
  loadTrees()
})

onMounted(loadTrees)

defineExpose({ selectFile })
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
