<script setup>
import { ref, computed, inject, onBeforeUnmount, nextTick } from 'vue'
import { MagicStick } from '@element-plus/icons-vue'
import {waitDraft} from './proposals.js'
import {ElMessage} from 'element-plus'
import { request, messageOf } from '../client.js'
import { nodesOf } from '../present.js'
import FlowDialog from '../shared/FlowDialog.vue'
import PlanSteps from '../templates/PlanSteps.vue'
import ReviewChecks from './ReviewChecks.vue'
import ProposalChanges from './ProposalChanges.vue'
import { draftOf, structureIssue } from './editing.js'
import { checkedDraft } from './examination.js'
const props = defineProps({ visible:Boolean, draft: Object, source: Object, initialInstruction: String, job:Object, mismatch:Boolean, current:Object, locked:Boolean })
const emit = defineEmits(['apply', 'close','hide'])
const replacing=ref(null)
const queue=inject('proposalQueue',null)
const instruction = ref(props.initialInstruction || ''),
  proposal = ref(props.job?.proposal),
  error = ref(props.job?.error||''),
  busy = ref(false),
  base = ref(props.job ? JSON.stringify(props.job.baseline) : ''),
  continuing = ref(false),
  dialog = ref()
const isNew = computed(() => !props.draft.steps.length)
const stale = computed(() => Boolean(proposal.value) && (props.mismatch || base.value !== JSON.stringify(props.draft)))
const passed = computed(
  () => proposal.value?.checks?.length && proposal.value.checks.every((x) => x.ok === true),
)
let pending
const jobId=ref('')
function background(){
 ElMessage.info(jobId.value.startsWith('tab-')?'已转到智能编排，请保持标签页打开。':'已转到智能编排，完成后会通知你。')
 emit('hide')
}
const phase=computed(()=>busy.value?'生成中':proposal.value?'查看结果':error.value?'生成失败':'智能编排')
defineExpose({phase})
function dismiss(){
 if(busy.value||proposal.value||error.value)emit('hide')
 else emit('close')
}
function accept(){
 if(stale.value&&replacing.value!==JSON.stringify(props.draft)){
   replacing.value=JSON.stringify(props.draft)
   return
 }
 if(jobId.value)queue?.applied(jobId.value)
 emit('apply',draftOf(proposal.value.template),JSON.stringify(props.draft),stale.value?null:checkedDraft(proposal.value))
}
async function preview() {
  if (busy.value || !instruction.value.trim() || instruction.value.length>4000) return
  busy.value = true
  error.value = ''
  const ctrl = (pending = new AbortController())
  const source = continuing.value && proposal.value ? base.value : JSON.stringify(props.draft)
  try {
    const template =
      continuing.value && proposal.value
        ? draftOf(proposal.value.template)
        : isNew.value && !props.draft.name.trim()
          ? null
          : draftOf(props.draft)
    if (template && props.source?.id && props.source.digest) {
      const { id, source, digest } = props.source
      Object.assign(template, { id, source, digest })
    }
    jobId.value=''
    const body={instruction:instruction.value.trim(),template,baseline:JSON.parse(source),
      source:props.source?.id?{id:props.source.id,source:props.source.source,digest:props.source.digest}:null}
    let data
    if(queue){
      const job=await queue.submit(body)
      jobId.value=job.id
      data=await waitDraft(job.id,ctrl.signal)
    }else data=await request('/templates/propose',body,{signal:ctrl.signal,timeout:180000})
    if (ctrl.signal.aborted) return
    if (
      !data?.template?.steps?.length ||
      !Array.isArray(data.changes) ||
      !Array.isArray(data.checks) ||
      !data.checks.length
    )
      throw Error('智能编排没有返回完整的提案和检查结果。请保留原草稿重试。')
    const issue = structureIssue(data.template.steps)
    if (issue) throw Error(issue)
    if (!data.proposal) throw Error('未取得提案凭证，请保留原草稿重试。')
    checkedDraft(data)
    proposal.value = data
    base.value = source
    continuing.value = false
  } catch (e) {
    if (!ctrl.signal.aborted) error.value = messageOf(e)
  } finally {
    busy.value = false
    await nextTick()
    dialog.value?.top()
  }
}
function refine() {
  continuing.value = true
  instruction.value = ''
  error.value = ''
}
function backToPreview() {
  continuing.value = false
  error.value = ''
}
onBeforeUnmount(() => pending?.abort())
</script>
<template>
  <FlowDialog v-if="visible"
    ref="dialog"
    :title="proposal && !continuing ? '核对修改提案' : '智能编排'"
    :wide="!!proposal && !continuing"
    @close="dismiss"
  >
    <div v-if="error" class="wf-note bad" role="alert">{{ error }}</div>
    <template v-if="!proposal || continuing">
      <div class="wf-stack">
        <p v-if="continuing">继续调整「{{ proposal.template.name }}」，原草稿仍然保留。</p>
        <label class="wf-field"
          >{{ isNew && !continuing ? '描述你需要的工作流' : '描述要调整的内容' }}
          <textarea
            class="wf-input"
            v-model="instruction"
            aria-label="修改要求"
            rows="5"
            maxlength="4000"
            :placeholder="
              isNew && !continuing
                ? '例如，先分析需求，人工确认后夜间并行开发，最后验收。'
                : '例如，方案设计后增加人工确认，验收最多三轮。'
            "
            :disabled="busy"
          />
        </label>
        <small v-if="instruction.length>4000" role="alert">需求超过 4000 字，请精简后再生成提案。</small>
        <small v-else>确认后才会应用到草稿。等待时可转到智能编排继续生成。</small>
        <p v-if="busy" class="wf-note info" role="status">{{jobId?'正在生成并校验流程…':'正在提交…'}}</p>
      </div>
    </template>
    <div v-else class="layout">
      <div class="wf-stack">
        <div class="wf-row">
          <b>{{ proposal.template.name }}</b
          ><small>{{ nodesOf(proposal.template).length }} 个节点</small>
        </div>
        <p class="wf-note warn" role="alert" v-if="locked">当前模板只读。请返回模板库，从提案创建个人副本。</p>
        <p class="wf-note warn" role="alert" v-else-if="stale">当前草稿已变化。下方对比的是当前内容与提案，替换后可撤销。</p>
        <small v-if="proposal.repaired">首次提案未通过校验，已自动修正并重新校验。请核对变更。</small>
        <h4>变更内容</h4>
        <ProposalChanges :draft="current||draft" :proposal="proposal" />
        <h4>隔离检查</h4>
        <ReviewChecks :items="proposal.checks" />
        <small v-if="proposal.provider">提案来源 · {{ proposal.provider }}</small>
      </div>
      <div class="wf-stack">
        <h4>调整后的流程</h4>
        <PlanSteps :template="proposal.template" />
      </div>
    </div>
    <template #footer>
      <button v-if="busy&&jobId" type="button" class="wf-btn" @click="background">转后台生成</button>
      <button v-else type="button" class="wf-btn" @click="dismiss">
        {{ busy ? '稍后查看' : (job||proposal) ? '稍后处理' : '取消' }}
      </button>
      <template v-if="!proposal || continuing">
        <button v-if="continuing" type="button" class="wf-btn" :disabled="busy" @click="backToPreview">
          返回预览
        </button>
        <button
          type="button"
          class="wf-btn primary"
          :disabled="busy || !instruction.trim() || instruction.length>4000"
          @click="preview"
        >
          <MagicStick />{{ busy ? '生成中…' : '生成提案' }}
        </button>
      </template>
      <template v-else>
        <button type="button" class="wf-btn" @click="emit('close')">放弃本次调整</button>
        <button type="button" class="wf-btn primary" :disabled="!passed" @click="accept">覆盖当前草稿</button>
      </template>
    </template>
  </FlowDialog>
  <FlowDialog v-if="replacing" title="替换当前草稿？" @close="replacing=null">
    <p>将用「{{proposal.template.name}}」的全部配置替换「{{draft.name||'未命名草稿'}}」。不会自动保存或发布，可以撤销本次替换。</p>
    <template #footer>
      <button type="button" class="wf-btn" @click="replacing=null">保留当前草稿</button>
      <button type="button" class="wf-btn primary" @click="accept">确认替换</button>
    </template>
  </FlowDialog>
</template>
<style scoped>
.layout {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
}
.layout > div {
  min-width: 0;
}

@media (max-width: 700px) {
  .layout {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
