<script setup>
import PlanSteps from '../templates/PlanSteps.vue'
import { ElMessageBox } from 'element-plus'
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import { ArrowLeft, MagicStick, CircleCheck, RefreshLeft } from '@element-plus/icons-vue'
import { nodesOf } from '../present.js'
import FlowDialog from '../shared/FlowDialog.vue'
import DiscardDialog from './DiscardDialog.vue'
import AssistantProposal from './AssistantProposal.vue'
import DesignerCanvas from './DesignerCanvas.vue'
import NodeSettings from './NodeSettings.vue'
import NodePicker from './NodePicker.vue'
import NodeActions from './NodeActions.vue'
import ReviewChecks from './ReviewChecks.vue'
import ProposalChanges from './ProposalChanges.vue'
import { useDraft } from './useDraft.js'
import { originOf, repairPair } from './editing.js'

const props = defineProps({ preview:Boolean, detail:Boolean, template: Object, catalog: { type: Object, required: true }, initialInstruction: String })
const emit = defineEmits(['copy','start','cancel', 'saved', 'launch'])
const {
  source,
  catalog,
  updates,
  copyOnly,
  resolveReferences,
  draft,
  updating,
  dirty,
  canLeave,
  settle,
  confirmLeave,
  busy,
  back,
  focus,
  inspector,
  board,
  heading,
  notice,
  cursor,
  select,
  message,
  conflict,
  change,
  apply,
  snapshot,
  undo,
  trial,
  review,
  submit,
} = useDraft(props, emit)

let observer
function fitBoard(){
 const el=board.value
 if(el) el.style.setProperty('--canvas-height',Math.max(310,window.innerHeight-el.getBoundingClientRect().top-14)+'px')
}
function dismissOutside(event){
  if(!inspector.value || busy.value || event.composedPath().includes(inspector.value)) return
  if(event.target.closest('button[data-node],dialog,.el-overlay,.el-popper,[role="dialog"],[role="listbox"]')) return
  // Outside clicks keep focus on the control the user just chose.
  focus.value=''
}
onMounted(()=>{
 document.addEventListener('click',dismissOutside,true)
 observer=new ResizeObserver(fitBoard)
 observer.observe(board.value.closest('fieldset').querySelector('header'))
 const overview=board.value.parentElement.querySelector('.overview')
 if(overview)observer.observe(overview)
 window.addEventListener('resize',fitBoard)
 fitBoard()
})
onBeforeUnmount(()=>{document.removeEventListener('click',dismissOutside,true);observer?.disconnect();window.removeEventListener('resize',fitBoard)})
const locked=ref(props.detail)
defineExpose({ dirty, canLeave, draft, source, locked, apply })
function unlock(){
  if(!props.preview && props.detail && props.catalog.capabilities?.canPublish){locked.value=false;requestAnimationFrame(fitBoard)}
}
async function publish(){
  if(await ElMessageBox.confirm('发布后，新发起的流程将使用新版。已发起的流程保持原版本。','发布公司模板',{confirmButtonText:'确认发布',cancelButtonText:'取消'}).then(()=>true,()=>false)) await submit('publish')
}
const assistantPanel=ref(null), suspended=ref(false)
const picker = ref(''),
  assistant = ref(!!props.initialInstruction),
  instruction = ref(props.initialInstruction),
  comparing = ref(false),
  removal = ref(false)
const origin = computed(() => originOf(source.value, copyOnly.value))
const count = computed(() => nodesOf(draft.value).length)
function acceptReferences() {
  comparing.value = false
  resolveReferences()
}
function confirmRemoval() {
  removal.value = false
  change(focus.value, 'delete')
}
function choose(node) {
  const action = picker.value
  picker.value = ''
  if (action === 'branch') change(focus.value, 'branch', node)
  else change(action === 'append' ? '' : focus.value, 'insert', [{ nodes: [node] }])
}
</script>
<template>
  <fieldset class="wf-stack designer" :disabled="!!busy" :aria-busy="!!busy">
    <header class="wf-head">
      <div class="wf-row identity">
        <button
          type="button"
          class="wf-btn icon"
           :aria-label="preview?'返回草稿列表':'返回模板库'"
          :title="preview?'返回草稿列表':'返回模板库'"
          @click="preview?emit('cancel'):back()"
        >
          <ArrowLeft />
        </button>
        <input v-if="!locked" ref="heading" class="wf-input name" aria-label="模板名称" maxlength="100" placeholder="输入模板名称" v-model="draft.name"/>
        <h1 v-if="locked" @dblclick="unlock" :title="!preview&&locked&&catalog.capabilities?.canPublish?'双击编辑公司模板':undefined">{{template.name}}</h1>
        <small v-if="preview">智能编排草稿</small><small v-else-if="detail">公司模板 · v{{template.version}} · {{locked?'只读':'维护中'}}</small>
        <small class="stats">{{draft.steps.length}} 步 · {{count}} 个节点</small>
        <small v-if="locked && template.description" class="description" :title="template.description">{{template.description}}</small>
        <small v-if="busy" role="status">{{ busy }}</small>
        <small v-else-if="dirty">{{ trial?.passed ? '已校验 · 待保存' : '未保存' }}</small>
      </div>
      <div v-if="preview" class="wf-row tools"><slot/></div><div v-else-if="locked" class="wf-row tools">
        
        <button class="wf-btn" type="button" @click="emit('copy')">复制为个人模板</button>
        <button class="wf-btn primary" type="button" @click="emit('start',template)">从模板发起</button>
      </div>
      <div v-else class="wf-row tools">
        <button type="button" v-if="snapshot" class="wf-btn icon" title="撤销上次结构调整或提案" aria-label="撤销调整" @click="undo"><RefreshLeft/></button>
        <button
          type="button"
          class="wf-btn"
          :disabled="!assistantPanel && !catalog.capabilities?.aiPropose"
          :title="catalog.capabilities?.aiPropose ? '生成或修改草稿' : '当前未配置 AI 起草能力'"
          @click="assistant = true"
        >
          <MagicStick :class="{spinning:assistantPanel?.phase==='生成中'}"/>{{assistantPanel?.phase||'智能编排'}}
        </button>
        
        <button type="button" class="wf-btn" @click="submit('validate')"><CircleCheck />校验</button>
        <button v-if="updating" type="button" class="wf-btn" @click="submit('save', true)">
          另存副本
        </button>
        <button v-if="detail" class="wf-btn primary" type="button" :disabled="!dirty" @click="publish">发布公司模板</button>
        <button v-else-if="!copyOnly" type="button" class="wf-btn" @click="submit('save')">保存</button>
        <button v-if="!detail" type="button" class="wf-btn primary" @click="submit('launch')">
          {{ copyOnly ? '另存并发起' : '保存并发起' }}
        </button>
      </div>
    </header>
    <section class="wf-card editor">
      <div v-if="!locked" class="overview">
        <label class="wf-field">模板分类
          <input class="wf-input" v-model="draft.category" list="workflow-categories" maxlength="24" placeholder="选择或填写分类"/>
          <datalist id="workflow-categories"><option v-for="c in ['研发','需求与评审','测试验收','文档处理','其他']" :key="c" :value="c"/></datalist>
        </label>
        <label class="wf-field"
          >适用场景（可选）
          <textarea
            rows="1"
            class="wf-input"
            aria-label="适用场景"
            placeholder="什么时候使用这个模板"
            maxlength="1000"
            v-model="draft.description"
          />
        </label>
      </div>
      <p class="wf-note bad" v-if="message" ref="notice" role="alert">
        {{ message }}
        <button v-if="updates" class="wf-btn small" type="button" @click="comparing = true">
          核对公共节点更新
        </button>
        <button v-else-if="conflict" class="wf-btn small" type="button" @click="submit('save', true)">
          另存为个人副本
        </button>
      </p>
      <p v-if="copyOnly" class="wf-note">原模板还有其他修改，请另存副本。</p>
      <div ref="board" class="layout" :class="{ inspecting: cursor }">
        <DesignerCanvas :readonly="locked"
          :steps="draft.steps"
          :selected="focus"
          :catalog="catalog"
          @select="select"
          @add="picker = 'append'"
          @pair="change('', 'insert', repairPair(catalog.publicNodes))"
          @assist="assistant = true"
        />
        <Teleport to="body">
        <aside v-if="cursor" class="wf inspector" ref="inspector" @keydown.esc.stop="select('')" :inert="!!busy">
          <div class="wf-stack">
          <button v-if="locked" type="button" class="wf-btn small wf-right" @click="select('')">关闭节点详情</button>
          <PlanSteps v-if="locked" :key="'read-'+focus" expanded :template="{...template,steps:[{nodes:[cursor.node]}]}"/>
          <NodeSettings v-else
            :key="focus"
            :model-value="cursor.node"
            :steps="draft.steps"
            :catalog="catalog"
            :index="cursor.index"
            :pair="cursor.pair"
            @close="select('')"
          >
            <NodeActions
              :cursor="cursor"
              :count="draft.steps.length"
              @change="change(focus, $event)"
              @pick="picker = $event"
              @remove="removal = true"
            />
          </NodeSettings>
          <button class="wf-btn return" type="button" @click="select('')">返回执行流程</button>
          </div>
        </aside>
        </Teleport>
      </div>
    </section>
  </fieldset>
  <NodePicker
    v-if="picker"
    :branch="picker === 'branch'"
    :catalog="catalog"
    @close="picker = ''"
    @choose="choose"
  />
  <AssistantProposal
    v-if="assistant||suspended"
    ref="assistantPanel" :visible="assistant" @hide="suspended=true;assistant=false"
    :initial-instruction="instruction"
    :draft="draft"
    :source="source"
    @close="assistant = false; suspended=false; instruction = ''"
    @apply="
      (...args) => {
        assistant = false
        suspended=false
        instruction = ''
        apply(...args)
      }
    "
  />
  <FlowDialog v-if="comparing && updates" title="核对公共节点更新" @close="comparing = false">
    <div class="wf-stack">
      <p v-if="updates.updated">
        {{ updates.updated }} 个节点将采用新版执行内容，保留已设的时段、审批与依赖。
      </p>
      <p v-if="updates.independent">
        {{ updates.independent }} 个节点已手动修改执行内容，将保留修改并独立维护。
      </p>
      <p v-if="!updates.updated && !updates.independent">
        本次只更新来源模板的版本记录。草稿内容保持不变。
      </p>
      <p v-if="updates.copyOnly" class="wf-note warn">原模板还有其他修改。核对后请另存副本。</p>
      <ProposalChanges :draft="draft" :proposal="updates" />
      <small>更新后只校验草稿，保存时才写入个人模板。</small>
    </div>
    <template #footer>
      <button type="button" class="wf-btn" @click="comparing = false">保留原草稿</button>
      <button type="button" class="wf-btn primary" @click="acceptReferences">更新引用并校验</button>
    </template>
  </FlowDialog>
  <FlowDialog
    v-if="removal && cursor"
    :title="cursor.pair ? '删除整组修复与验收？' : '删除此节点？'"
    @close="removal = false"
  >
    <p>
      {{
        cursor.pair
          ? '将同时移除专用修复和对应的验收节点。'
          : '将从草稿中移除「' + cursor.node.name + '」。'
      }}
      已发起的流程保持不变。
    </p>
    <template #footer>
      <button type="button" class="wf-btn" @click="removal = false">取消</button>
      <button type="button" class="wf-btn danger" @click="confirmRemoval">确认删除</button>
    </template>
  </FlowDialog>
  <FlowDialog
    v-if="review && trial"
    :title="trial.passed ? '模板校验通过' : '请修正后重新校验'"
    @close="review = false"
  >
    <div class="wf-stack">
      <p>「{{ draft.name }}」 · {{ count }} 个节点</p>
      <ReviewChecks :items="trial.checks" />
      <small>隔离检查不派工，不会修改模板或启动流程。</small>
    </div>
    <template #footer
      ><button type="button" class="wf-btn primary" @click="review = false">返回草稿</button></template
    >
  </FlowDialog>
  <DiscardDialog v-if="confirmLeave" @decide="settle" />
</template>
<style scoped>
@media(prefers-reduced-motion:no-preference){.spinning{animation:turn 1.7s linear infinite}@keyframes turn{to{transform:rotate(360deg)}}}
.designer {
  padding: 0;
  margin: 0;
  border: 0;
  min-width: 0;
  container-type: inline-size;
}
.editor.wf-card {
  padding: 0;
  overflow: clip;
}
.overview {
  display: grid;
  grid-template-columns: minmax(118px,.6fr) minmax(0, 1fr) minmax(0, 1.35fr);
  gap: 14px;
  padding: 18px 22px 12px;
}
.overview textarea {
  field-sizing: content;
  min-height: 39px;
  max-height: 96px;
}
.summary {
  padding: 4px 22px 14px;
  min-height: 42px;
}
.summary b {
  font-size: 14px;
}
.editor > .wf-note {
  margin: 0 22px 10px;
}
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  border-top: 1px solid var(--bh-line);
}
.layout.inspecting {
  grid-template-columns: minmax(0, 1fr) clamp(375px,32vw,535px);
}
@container (min-width:756px) {
  .layout {
    grid-template-rows: minmax(0, 1fr);
    height:var(--canvas-height,65dvh);
  }
  .layout .designer-board {
    overflow: auto;
    min-height: 0;
    overscroll-behavior: contain;
  }
}
.wf.inspector{
 position:fixed;inset:0 0 0 auto;width:min(100vw,clamp(375px,32vw,535px));height:100dvh;
 z-index:1500;overflow:auto;overscroll-behavior:contain;background:var(--bh-surface);
 padding:15px 18px 22px;border-left:1px solid var(--bh-line);box-shadow:-8px 0 28px #15244314;
}
.return{display:none}
.wf .designer{gap:8px}
.designer .identity{flex:1;min-width:min(255px,100%);flex-wrap:nowrap}
.identity .name{flex:1;max-width:450px;height:36px;min-width:90px;font-size:16px;font-weight:650;background:var(--bh-surface)}
.identity h1{font-size:18px}
.identity small,.identity h1{white-space:nowrap}
.identity .description,.identity h1{overflow:hidden;text-overflow:ellipsis}
.identity .description{border-left:1px solid var(--bh-line);padding-left:12px;min-width:0}
.editor .overview{grid-template-columns:minmax(190px,25%) 1fr;padding:8px 14px;gap:16px}
.overview .wf-field{display:flex;align-items:center;white-space:nowrap;font-size:13px;gap:8px}
.overview .wf-input{min-width:0;flex:1;min-height:32px;padding:5px 9px;font-size:13px}
.tools .wf-btn{padding:7px 10px}
.tools .wf-btn.icon{padding:7px}
.identity .stats{margin-right:auto}
.designer .tools{gap:6px}
@container(max-width:980px){.identity .stats{display:none}.designer .identity{min-width:min(195px,100%)}}
@container (max-width:755px){
 .identity .description{display:none}
 .editor .overview{grid-template-columns:1fr;gap:6px}
 .layout.inspecting{grid-template-columns:minmax(0,1fr)}
 .layout .designer-board{overflow:auto}
}
@media(max-width:755px){.wf.inspector{width:100vw}.return{display:inline-flex}}
@container (max-width:440px) {
  .tools {
    gap: 6px;
  }
  .tools .wf-btn {
    font-size: 12px;
    padding: 7px 9px;
  }
  .tools .wf-btn > svg {
    display: none;
  }
}
@media (prefers-reduced-motion: no-preference) {
  .inspector {
    animation: wf-inspect 0.16s ease-out;
  }
  @keyframes wf-inspect {
    from {
      opacity: 0.7;
    }
  }
}
</style>
