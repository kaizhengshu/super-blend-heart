<script setup>
import { ref, computed, onBeforeUnmount } from 'vue'
import { ArrowRight, Search } from '@element-plus/icons-vue'
import { fromTask } from './fromTask.js'
import { messageOf } from '../client.js'
import { kindOf } from '../present.js'
import NodeIcon from '../shared/NodeIcon.vue'
import FlowDialog from '../shared/FlowDialog.vue'
import { makeNode, kinds, cloneSteps } from './editing.js'
const props = defineProps({ catalog: Object, branch: Boolean })
const emit = defineEmits(['close', 'choose'])
const tab = ref('basic'),
  query = ref(''),
  error = ref(''),
  task = ref(),
  busy = ref(false)
const tabs = computed(() => [
  ['basic', '基本节点'],
  ['mine', '我的节点', props.catalog.personalNodes?.length || 0],
  ['shared', '公共节点', props.catalog.publicNodes?.length || 0],
  ['job', '任务模板', props.catalog.taskTemplates?.length || 0],
])
const descriptions = {
  prompt: '用节点指令安排工作',
  pack: '关联研发题与执行阶段',
  human: '由人核对清单与结论',

}
const basicKinds = Object.entries(kinds).filter(([key]) => key !== 'script')
function chooseTool(tool) {
  emit('choose', { ...makeNode('script'), name: tool.name, scriptId: tool.id, expected: tool.output || '' })
}
function disabledReason(kind) {
  if (kind === 'pack' && !props.catalog.packs?.length) return '暂无可选 Pack'
  if (kind === 'script' && !props.catalog.scripts?.length) return '暂无已登记脚本'
  return ''
}
const filtered = computed(() => {
  const choices = tab.value==='mine'?props.catalog.personalNodes:tab.value === 'job' ? props.catalog.taskTemplates : props.catalog.publicNodes
  const q = query.value.trim().toLowerCase()
  return (choices || []).filter((x) => [x.name, x.id].join(' ').toLowerCase().includes(q))
})
function add(kind, shared) {
  if(tab.value==='mine'){
    const {digest,...saved}=shared
    emit('choose',cloneSteps([{nodes:[saved]}])[0].nodes[0])
    return
  }
  const node = makeNode(kind, shared)
  if (!shared && kind === 'pack') node.packId = ''
  if (!shared && kind === 'script') node.scriptId = ''
  emit('choose', node)
}
function setTab(key) {
  tab.value = key
  task.value = null
  error.value = ''
  query.value = ''
}
let pending
async function importTask(id) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  const ctrl = (pending = new AbortController())
  try {
    const report = await fromTask(props.catalog, id, ctrl.signal)
    if (!report) return
    if (ctrl.signal.aborted) return
    if (!report?.node || !kinds[report.node.kind] || !report.node.name || !Array.isArray(report.changes))
      throw Error('未取得兼容的执行定义，请核对任务模板。')
    task.value = report
  } catch (e) {
    if (!ctrl.signal.aborted) error.value = messageOf(e)
  } finally {
    busy.value = false
  }
}
function insertTask() {
  const node = cloneSteps([{ nodes: [task.value.node] }])[0].nodes[0]
  emit('choose', node)
}
onBeforeUnmount(() => pending?.abort())
</script>
<template>
  <FlowDialog :title="branch ? '增加并行分支' : '添加步骤'" @close="emit('close')">
    <div v-if="task" class="wf-stack">
      <p class="wf-note info">只复用执行定义，原定时任务的触发时间、开关和执行历史保持独立。</p>
      <div class="wf-row">
        <NodeIcon :node="task.node" /><b>{{ task.node.name }}</b
        ><small>{{ kindOf(task.node) }}</small>
      </div>
      <p v-if="task.node.prompt" class="wf-prose">{{ task.node.prompt }}</p>
      <p v-if="task.node.expected">预期产物 · {{ task.node.expected }}</p>
      <p v-if="task.node.acceptance">验收条件 · {{ task.node.acceptance }}</p>
      <h4>转换说明</h4>
      <p v-for="(change, i) in task.changes" :key="i">{{ change }}</p>
      <small>{{
        task.node.ref ? '引用公共节点，后续发起时跟随已发布版本。' : '复制后独立维护。'
      }}</small>
    </div>
    <div v-else class="wf-stack">
      <div class="wf-segment" role="group" aria-label="节点来源">
        <button
          type="button"
          v-for="[key, label, count] in tabs"
          :key="key"
          :aria-pressed="tab === key"
          :disabled="busy"
          @click="setTab(key)"
        >
          {{ label }} <small v-if="count">{{ count }}</small>
        </button>
      </div>
      <div v-if="tab === 'basic'" class="pick-grid">
        <button
          type="button"
          class="option"
          v-for="[key, name] in basicKinds"
          :key="key"
          :disabled="!!disabledReason(key)"
          @click="add(key)"
        >
          <NodeIcon :node="{ kind: key }" />
          <b>{{ name }}</b>
          <small>{{ disabledReason(key) || descriptions[key] }}</small>
        </button>
        <details class="tool-list">
          <summary>更多 · 内置工具</summary>
          <small>按固定规则生成文件，无需模型会话。</small>
          <small v-if="disabledReason('script')">{{ disabledReason('script') }}</small>
          <button type="button" class="option" v-for="tool in catalog.scripts" :key="tool.id" @click="chooseTool(tool)">
            <b>{{ tool.name }}</b><small>{{ tool.description || tool.output }}</small>
          </button>
        </details>
      </div>
      <template v-else>
        <label class="wf-search"
          ><Search class="wf-icon" /><input
            type="search"
            v-model="query"
            aria-label="查找节点或模板"
            placeholder="按名称或编号查找"
        /></label>
        <small>{{
          tab === 'job'
            ? '选择任务模板，先预览保留的内容与差异。'
            : tab==='mine'?'复制后独立维护，不会改动原节点。'
            : '引用后，下一次发起时自动使用已发布的新版。'
        }}</small>
        <p role="alert" v-if="error" class="wf-note bad">{{ error }}</p>
        <p v-if="busy" class="wf-note">正在核对执行定义…</p>
        <p v-if="!filtered.length" class="wf-note">
          {{
            query
              ? '没有匹配的结果。'
              : tab === 'job'
                ? '当前没有可复用的任务模板。'
                : tab==='mine'?'在节点设置中点击「存为我的节点」后可在这里选用。'
                : '当前没有已发布的公共节点。'
          }}
        </p>
        <button
          type="button"
          class="option item wf-row"
          v-for="item in filtered"
          :key="item.id"
          :disabled="busy"
          @click="tab === 'job' ? importTask(item.id) : add(item.kind, item)"
        >
          <NodeIcon :node="item" />
          <span class="wf-flex"
            ><b>{{ item.name || item.id }}</b
            ><small class="wf-cut">{{
              tab === 'mine'?kindOf(item):tab === 'job' ? (item.compatible?item.id:item.reason) : kindOf(item) + ' · v' + item.version
            }}</small></span
          >
          <ArrowRight class="wf-icon" />
        </button>
      </template>
    </div>
    <template v-if="task" #footer>
      <button type="button" class="wf-btn" @click="task = null">返回选择</button>
      <button type="button" class="wf-btn primary" @click="insertTask">添加到草稿</button>
    </template>
  </FlowDialog>
</template>
<style scoped>
.tool-list { padding: 12px; border: 1px solid var(--wf-line, #dbe1ed); border-radius: 10px; }
.tool-list summary { cursor:pointer; font-weight:600 }
.tool-list[open] { grid-column: 1/-1 }
.tool-list button { width:100%; margin-top:8px }
.pick-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.option {
  border: 1px solid var(--bh-line);
  border-radius: var(--bh-radius-sm);
  background: var(--bh-surface);
  text-align: left;
  padding: 15px;
}
.option:hover:not(:disabled) {
  border-color: var(--wf-brand);
  background: var(--wf-sky);
}
.pick-grid button {
  display: grid;
  justify-items: start;
  gap: 5px;
}
.item {
  flex-wrap: nowrap;
  padding: 10px;
}
@media (max-width: 370px) {
  .option {
    padding: 9px;
  }
}
.wf-segment{flex-wrap:wrap}
</style>
