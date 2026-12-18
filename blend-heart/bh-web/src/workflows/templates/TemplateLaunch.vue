<script setup>
import {computed,ref,shallowRef,reactive,onBeforeUnmount,nextTick,watch} from 'vue'
import { useRouter } from 'vue-router'
import { useAutoReloadGuard } from '../../composables/useAutoReloadGuard.js'
import { Edit, View, VideoPlay, Check, Lock } from '@element-plus/icons-vue'
import { messageOf, requestKey, workflowApi } from '../client.js'
import { nodesOf, sourceOf, detailPath } from '../present.js'
import FlowDialog from '../shared/FlowDialog.vue'
import Materials from '../shared/Materials.vue'
import PlanSteps from './PlanSteps.vue'

const props=defineProps({template:{type:Object,required:true},catalog:{type:Object,required:true},seed:Object,noEdit:Boolean})
const emit=defineEmits(['close','edit','refresh'])
const router=useRouter()
const panel=ref(),preview=shallowRef(null),busy=ref(false),failure=ref(''),stale=ref(false)
const launching=ref(false),unconfirmed=ref(false),confirmLeave=ref(false)
const payload=reactive({
 title:props.seed?.title||'',requirement:props.seed?.requirement||'',instructions:props.seed?.instructions||'',
 systemIds:[...(props.seed?.systemIds||[])], materials:[...(props.seed?.materials||[])],
 manualApprovals:[...(props.seed?.manualApprovals||[])],
})
const constraintsExpanded=ref(!!payload.instructions.trim())
const parameters=reactive({...props.seed?.parameters})
const launchFields=computed(()=>{
 const fields=new Map()
 for(const n of nodesOf(props.template)){
   if(n.kind!=='pack')continue
   for(const spec of props.catalog.packs?.find(p=>p.id===n.packId)?.inputs||[]){
     if(spec.source==='launch')fields.set(spec.key,{...spec,required:spec.required||fields.get(spec.key)?.required})
   }
 }
 return [...fields.values()]
})
const requestId=ref(props.seed?.requestId||'')
const requestExpanded=ref(!!requestId.value)
const normalizedRequestId=computed(()=>requestId.value.trim())
const separateRequest=computed(()=>!!props.seed?.parentRunId&&!!normalizedRequestId.value&&normalizedRequestId.value!==props.seed.requestId)
const parentRunId=computed(()=>separateRequest.value?undefined:props.seed?.parentRunId)
const invalidRequestId=computed(()=>{
 const id=normalizedRequestId.value
 return !!id&&(!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,95}$/.test(id)||Object.hasOwn(Object.prototype,id))
})
const nodes=computed(()=>nodesOf(props.template))
const packs=computed(()=>nodes.value.filter(n=>n.kind==='pack'))
const titles=reactive({})
const suggested=ref(false)
const confirmedAll=reactive({})
const pendingTarget=computed(()=>suggested.value&&payload.systemIds.length>1?
 packs.value.find(n=>n.writes&&!n.systemId&&!validAssignments.value[n.id]&&confirmedAll[n.id]!==JSON.stringify(payload.systemIds))?.id||'':'')
async function suggest(){
 if(!ready.value||busy.value)return
 busy.value=true
 failure.value=''
 try{
   const digest=props.template.digest, inputs=values()
   const fingerprint=JSON.stringify(inputs)
   const suggestion=await workflowApi.suggestTopics({templateId:props.template.id,source:props.template.source,digest,inputs},controller.signal)
   if(!active||props.template.digest!==digest||JSON.stringify(values())!==fingerprint)return
   Object.assign(titles,suggestion.titles)
   Object.assign(assignments,suggestion.assignments)
   suggested.value=true
 }catch(e){failure.value=messageOf(e)}
 finally{busy.value=false}
}
const approvals=computed(()=>nodes.value.filter(n=>n.aiApproval))
const writers=computed(()=>nodes.value.filter(n=>n.writes&&!n.systemId))
const mandatorySystems=computed(()=>[...new Set(nodes.value.map(n=>n.systemId).filter(Boolean))])
const needsSystem=computed(()=>mandatorySystems.value.length>0||writers.value.length>0)
const systemOptions=computed(()=>props.catalog.systems||[])
const unregistered=computed(()=>payload.systemIds.filter(id=>!systemOptions.value.some(s=>s.id===id)))
const unavailable=computed(()=>systemOptions.value.filter(s=>s.available===false&&payload.systemIds.includes(s.id)).map(s=>s.id))
const modelOffline=computed(()=>props.catalog.capabilities?.model===false&&nodes.value.some(n=>['prompt','pack'].includes(n.kind)))
// Keep fixed systems even when the select clears its optional tags by keyboard.
function selectSystems(ids){
 payload.systemIds=[...new Set([...mandatorySystems.value,...ids])]
}
watch(mandatorySystems,(_,previous=[])=>{
 selectSystems(payload.systemIds.filter(id=>!previous.includes(id)))
},{immediate:true})
const assignments=reactive({...props.seed?.assignments})
const validAssignments=computed(()=>Object.fromEntries(writers.value.filter(n=>payload.systemIds.includes(assignments[n.id])).map(n=>[n.id,assignments[n.id]])))
watch(()=>[...payload.systemIds],ids=>{
 for(const id of Object.keys(assignments))if(!ids.includes(assignments[id]))delete assignments[id]
})
const missingInput=computed(()=>{
 for(const field of launchFields.value)if(field.required&&!parameters[field.key]?.trim())return '请填写'+field.label
 if(!payload.requirement.trim()&&!payload.materials.some(m=>m.role==='requirement'))return '请填写需求，或添加主需求文件。'
 if(invalidRequestId.value)return '请核对关联需求编号。'
 if(unregistered.value.length)return '请在系统登记中核对 '+unregistered.value.join('、')
 if(needsSystem.value&&!payload.systemIds.length)return '写入代码前，请选择涉及的业务系统。'
 return ''
})
const ready=computed(()=>!missingInput.value)
const controller=new AbortController()
let active=true
onBeforeUnmount(()=>{active=false;controller.abort()})
watch(()=>props.template.digest,()=>{
 if(launching.value||unconfirmed.value)return // The exact submitted plan remains the only safe recovery target.
 preview.value=null;failure.value='模板已刷新，请再次预览。';stale.value=false
})
function values(){
 const values=Object.fromEntries(launchFields.value.map(x=>[x.key,parameters[x.key]||'']))
 const topicTitles=Object.fromEntries(packs.value.filter(n=>titles[n.id]?.trim()).map(n=>[n.id,titles[n.id].trim()]))
 return {...payload,...(Object.keys(topicTitles).length?{topicTitles}:{}),...(launchFields.value.length?{parameters:values}:{}),...(normalizedRequestId.value?{requestId:normalizedRequestId.value}:{}),...(parentRunId.value?{parentRunId:parentRunId.value}:{}),...(Object.keys(validAssignments.value).length?{assignments:validAssignments.value}:{}),manualApprovals:payload.manualApprovals.filter(id=>approvals.value.some(n=>n.id===id))}
}
// Compare the editable launch payload with what the form actually opened with.
// A passed-in seed belongs to another view and is also in-memory only.
const initialInputs=JSON.stringify(values())
useAutoReloadGuard(()=>busy.value||!!preview.value||!!props.seed||suggested.value||JSON.stringify(values())!==initialInputs)
function close(){
 if(busy.value)return
 if(unconfirmed.value){confirmLeave.value=true;return}
 emit('close')
}
function back(){
 if(busy.value||unconfirmed.value)return
 preview.value=null
 failure.value=''
 nextTick(()=>panel.value?.top())
}
async function check(){
 if(pendingTarget.value&&payload.systemIds.length>1){failure.value='请先确认开题节点负责的系统';return}
 if(busy.value||!ready.value)return
 busy.value=true
 failure.value=''
 stale.value=false
 const request=JSON.parse(JSON.stringify({templateId:props.template.id,source:props.template.source,digest:props.template.digest,inputs:values()}))
 try{
   const result=await workflowApi.preview(request,controller.signal)
   if(!active)return
   if(!result.token||result.template.id!==request.templateId||result.template.source!==request.source||result.template.digest!==request.digest)throw new Error('预览与当前模板不一致，请刷新后重试。')
   if((result.inputs?.parentRunId||null)!==(request.inputs.parentRunId||null))throw new Error('原实例关联未核对成功，请刷新后重新预览。')
   preview.value={...result,request,key:requestKey()}
   nextTick(()=>panel.value?.top())
 }catch(e){failure.value=messageOf(e);stale.value=e.status===409}
 finally{busy.value=false}
}
async function launch(){
 const plan=preview.value
 if(!plan||busy.value)return
 busy.value=true
 launching.value=true
 failure.value=''
 try{
   const result=await workflowApi.launch({...plan.request,token:plan.token,requestKey:plan.key})
   if(!result.run?.id)throw new Error('未收到流程编号，请核对运行记录。')
   unconfirmed.value=false
   if(active)await router.push(detailPath(result.run.id))
 }catch(e){
   if(unconfirmed.value||e?.unknown||!e?.status||e.status>=500){
     unconfirmed.value=true
     failure.value='发起结果待核对。请按原计划核对；若上次未受理，将按同一请求发起。'
   }else{
     failure.value=messageOf(e)
     if(e.status===409){preview.value=null;stale.value=true}
   }
 }finally{launching.value=false;busy.value=false}
}
</script>
<template>
 <FlowDialog ref="panel" :title="preview?'核对启动计划':'从模板发起'" :busy="busy" wide @close="close">
  <p v-if="noEdit" class="wf-note" :class="separateRequest?'warn':'info'">
   <template v-if="separateRequest">需求编号已更改，将作为另一项需求发起，不再关联原实例。</template>
   <template v-else>原实例 · <code>{{parentRunId}}</code>。新流程使用当前已发布的模板和公共节点，原实例保持不变。</template>
  </p>
  <div class="launch" :data-stage="preview?'preview':'inputs'">
   <div class="wf-stack">
    <div>
     <div class="wf-row">
      <h2>{{template.name}}</h2>
      <span class="wf-pill" data-tone="primary"><Lock v-if="template.source==='team'"/>{{sourceOf(template)}}</span>
     </div>
     <div class="wf-row wf-meta identity"><span>v{{template.version}}</span><code>{{template.id}}</code></div>
     <details v-if="preview" class="wf-fold hash"><summary>模板版本详情</summary><code>{{template.digest}}</code></details>
    </div>
    <p v-if="modelOffline" class="wf-note warn">模型执行器未启用。可先核对计划，模型节点需等执行器可用后才能运行。</p>
    <p v-if="unavailable.length" class="wf-note warn">目录暂不可用 · {{unavailable.join('、')}}。请核对系统登记中的路径。</p>
    <template v-if="!preview">
     <label class="wf-field">需求标题（可选）
      <input v-model="payload.title" class="wf-input" maxlength="80" placeholder="例如：提高预付行李券抵扣上限" :disabled="busy"/>
      <small>用于在流程实例中搜索。留空则在发起后自动提炼，不影响执行。</small>
     </label>
     <label class="wf-field">需求
      <textarea v-model="payload.requirement" class="wf-input" rows="4" aria-label="需求" autofocus placeholder="要解决什么问题？也可以导入一份主需求文件。" :disabled="busy"/>
     </label>
     <details class="wf-fold association" :open="constraintsExpanded" @toggle="constraintsExpanded=$event.target.open">
      <summary><span>补充执行约束（可选）</span><small v-if="payload.instructions.trim()">已填写</small></summary>
      <label class="wf-field">本次额外约束
       <textarea v-model="payload.instructions" class="wf-input" rows="2" aria-label="本次额外约束" placeholder="例如只改后端，保留旧接口兼容" :disabled="busy"/>
      </label>
      <small>写给本次流程的模型节点和 AI 复核。需求里已写就不用重复；这里不会新增自动验收规则。</small>
     </details>
     <label v-for="field in launchFields" :key="field.key" class="wf-field">
      {{field.label}}{{field.required?'':'（可选）'}}
      <input class="wf-input" v-model="parameters[field.key]" :required="field.required" maxlength="4000" :disabled="busy"/>
     </label>
     <Materials v-model="payload.materials" allow-requirement :disabled="busy"/>
     <details class="wf-fold association" :open="requestExpanded" @toggle="requestExpanded=$event.target.open">
      <summary><span>关联需求编号（可选）</span><small v-if="normalizedRequestId" class="wf-cut">{{normalizedRequestId}}</small></summary>
      <input v-model="requestId" class="wf-input" aria-label="关联需求编号" :aria-invalid="invalidRequestId" aria-describedby="workflow-request-hint" :disabled="busy" placeholder="例如 R01-905" autocomplete="off"/>
      <small id="workflow-request-hint" :class="{invalid:invalidRequestId}">
       {{invalidRequestId?'以英文字母或数字开头，只用字母、数字、短横线和下划线，最多 96 位。':noEdit?'留空沿用原需求编号，改为其他编号将解除原实例关联。':'同一编号下的流程会分别保存，留空则自动分配。'}}
      </small>
     </details>
     <div class="wf-field">涉及系统{{needsSystem?'（必选）':'（可选）'}}
       <el-select :model-value="payload.systemIds" @update:model-value="selectSystems" :teleported="false" multiple filterable default-first-option :disabled="busy" aria-label="涉及系统" placeholder="查找已登记系统">
         <el-option v-for="s in systemOptions" :key="s.id" :label="s.name&&s.name!==s.id?s.name+' · '+s.id:s.id" :value="s.id" :disabled="mandatorySystems.includes(s.id)"/>
         <el-option v-for="id in unregistered" :key="id" :value="id" :label="id+' · 未登记'" :disabled="mandatorySystems.includes(id)"/>
       </el-select>
       <small v-if="unregistered.length" class="invalid" role="alert">未登记的系统 · {{unregistered.join('、')}}。请先完成系统登记或移除额外系统。</small>
       <small v-else-if="mandatorySystems.length">模板已指定 {{mandatorySystems.join('、')}}，可另外添加系统。</small>
       <small v-else-if="needsSystem&&!systemOptions.length">暂无可选系统，请先完成系统登记。</small>
     </div>
     <details v-if="packs.length" class="wf-fold wf-note">
       <summary>开题名称 · 默认沿用节点名</summary>
       <div class="wf-stack">
         <label class="wf-field" v-for="n in packs" :key="n.id">{{n.name}}
           <input v-model="titles[n.id]" class="wf-input" :placeholder="n.name" maxlength="36" :disabled="busy"/>
         </label>
         <button type="button" class="wf-btn" :disabled="busy||!ready" @click="suggest">AI 补全名称与系统</button>
         <small>只发送需求文字、节点名称和已选系统。已有选择保留，预览后再发起。</small>
       </div>
     </details>
     <details v-if="writers.length && payload.systemIds.length" class="wf-fold wf-note" :open="!!pendingTarget">
      <summary>分支负责的系统 <small v-if="Object.keys(validAssignments).length">· 已指定 {{Object.keys(validAssignments).length}} 个节点</small></summary>
      <div class="wf-stack">
       <small>默认使用所有选中的系统。写入同一系统时依次执行，分别指定系统后可并行。</small>
       <label v-for="n in writers" :key="n.id" class="wf-field">{{n.name}}
        <small v-if="pendingTarget===n.id">目标不明确，请选择系统或<button class="wf-btn small" type="button" @click="confirmedAll[n.id]=JSON.stringify(payload.systemIds)">确认全部已选系统</button></small>
        <select class="wf-input" :value="validAssignments[n.id]||''" :disabled="busy" @change="assignments[n.id]=$event.target.value; delete confirmedAll[n.id]">
          <option value="">所有选中的系统</option>
          <option v-for="id in payload.systemIds" :key="id" :value="id">{{id}}</option>
        </select>
       </label>
      </div>
     </details>
     <div v-if="approvals.length" class="wf-note wf-stack">
      <b>确认方式</b>
      <label v-for="n in approvals" :key="n.id" class="wf-check">
       <input v-model="payload.manualApprovals" type="checkbox" :disabled="busy" :value="n.id"/>
       <span>{{n.name}}改为我来确认 <small>默认由 AI 代批</small></span>
      </label>
     </div>
    </template>
    <template v-else>
     <div class="wf-note info"><Check class="wf-icon"/> {{unconfirmed?'原计划已保留，不另建新实例。':'计划已核对，确认后将发起实际任务。'}}</div>
     <div v-if="preview.inputs.requestId" class="wf-field">关联需求编号<code>{{preview.inputs.requestId}}</code></div>
     <div class="wf-field">需求标题<p>{{preview.inputs.title||'发起后自动提炼'}}</p></div>
     <div class="wf-field">需求<p class="wf-prose">{{preview.inputs.requirement}}</p></div>
     <div v-if="preview.inputs.instructions" class="wf-field">补充执行约束<p class="wf-prose">{{preview.inputs.instructions}}</p></div>
     <div v-for="n in packs" :key="n.id" class="wf-field">{{n.name}} · 开题名称<p>{{preview.inputs.topicTitles?.[n.id]||n.name}}</p></div>
     <div v-if="preview.inputs.systemIds?.length" class="wf-field">涉及系统<p>{{preview.inputs.systemIds.join('、')}}</p></div>
     <p v-for="n in writers.filter(n=>validAssignments[n.id])" :key="n.id" class="wf-meta">{{n.name}} → {{validAssignments[n.id]}}</p>
     <Materials v-if="preview.inputs.materials?.length" :model-value="preview.inputs.materials" readonly/>
     <p v-for="n in approvals" :key="n.id" class="wf-note">{{n.name}} · {{payload.manualApprovals.includes(n.id)?'我来确认':'由 AI 代批，依据不足转人工'}}</p>
    </template>
   </div>
   <div class="wf-stack plan">
    <div class="wf-row between">
     <b>流程步骤 · {{nodes.length}} 个节点</b>
     <button v-if="!preview&&!noEdit" type="button" class="wf-btn small link" :disabled="busy" @click="$emit('edit',values())"><Edit/>{{template.source==='team'?'调整为个人副本':'调整节点'}}</button>
    </div>
    <PlanSteps :template="preview?.template||template" :manual="payload.manualApprovals"/>
   </div>
  </div>
  <template #footer>
   <div v-if="failure" role="alert" class="wf-note bad wf-flex">
    {{failure}}
    <button v-if="stale" type="button" class="wf-btn small" @click="$emit('refresh')">刷新模板</button>
   </div>
   <small v-else-if="!preview" class="wf-flex">{{missingInput||'预览不派工，确认后执行。'}}</small>
   <button type="button" class="wf-btn" :disabled="busy||unconfirmed" @click="preview?back():close()">{{preview?'返回修改':'取消'}}</button>
   <button v-if="preview" type="button" class="wf-btn primary" :disabled="busy" @click="launch"><VideoPlay/>{{busy?'处理中…':unconfirmed?'按原计划核对':'确认发起'}}</button>
   <button v-else type="button" class="wf-btn primary" :disabled="busy||!ready" @click="check"><View/>{{busy?'预览中…':'预览计划'}}</button>
  </template>
 </FlowDialog>
 <FlowDialog v-if="confirmLeave" title="发起结果还未核实" @close="confirmLeave=false">
  <p>关闭后，请先在运行记录中核对是否已发起，不要直接再提交一次。</p>
  <template #footer>
   <button type="button" class="wf-btn" autofocus @click="confirmLeave=false">保留此计划</button>
   <button type="button" class="wf-btn" @click="$emit('close')">关闭计划</button>
  </template>
 </FlowDialog>
</template>
<style scoped>
.launch{display:grid;grid-template-columns:1.15fr minmax(0,1fr);gap:24px;align-items:start}
.wf-note+.launch{margin-top:15px}
.launch>.wf-stack{min-width:0}
.identity{margin-top:5px}
.association summary{font-size:13px;font-weight:500}
.association summary small{display:inline-block;vertical-align:middle;max-width:45%;margin-left:4px}
.association[open] summary small{display:none}
.association input{margin:5px 0}
.invalid{color:var(--bh-danger)}
.hash summary{font-size:12px;padding:2px 0;display:list-item;width:fit-content}
.plan{background:var(--bh-paper);border-radius:var(--bh-radius);padding:14px;gap:8px}
.wf-field p{font-weight:400;max-height:200px;overflow:auto}
@media(min-width:801px){.plan{max-height:max(230px,calc(90dvh - 174px));overflow:auto;scrollbar-gutter:stable}}
@media(max-width:800px){.launch{grid-template-columns:minmax(0,1fr);gap:17px}.plan{padding:11px}}
@media(max-width:520px){footer .wf-flex{flex-basis:100%}}
</style>
