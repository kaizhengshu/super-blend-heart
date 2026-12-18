<script setup>
import {computed,reactive,ref,onBeforeUnmount,nextTick} from 'vue'
import {workflowApi,messageOf} from '../client.js'
import {actionNames} from './commands.js'
import {nodeById,stateText} from '../present.js'
import FlowDialog from '../shared/FlowDialog.vue'

const props=defineProps({run:{type:Object,required:true},node:{type:Object,required:true},type:{type:String,required:true},busy:Boolean,error:String,stale:Boolean})
const emit=defineEmits(['close','submit','refresh'])
const {run,node,type}=props
const panel=ref(),preview=ref(null),checking=ref(false),failure=ref(''),outdated=ref(false)
const start=ref(node.window?.slice(0,5)||'20:00'),end=ref(node.window?.slice(6)||'08:00')
const limited=ref(!!node.window),selected=ref([]),review=ref(true),note=ref('')
const windowValue=computed(()=>limited.value?start.value+'-'+end.value:'')
const validWindow=computed(()=>!limited.value||start.value&&end.value&&start.value!==end.value)
const windowOnly=type==='reschedule'
const modelNode=node.kind==='prompt'||node.kind==='pack'
const fields=[
 {key:'name',label:'节点名称',input:true},
 {key:'prompt',label:node.kind==='human'?'确认事项':'节点指令'},
 ...(node.kind==='human'?[]:[{key:'expected',label:'预期产物',input:true}]),
 {key:'acceptance',label:node.kind==='human'?'确认标准':'验收条件'}
]
const edits=reactive(Object.fromEntries(fields.map(f=>[f.key,node[f.key]||''])))
const autonomous=ref(!!node.autonomous)
const patch=computed(()=>{
 const changes=Object.fromEntries(Object.entries(edits).filter(([key,value])=>value!==(node[key]||'')))
 if(modelNode&&autonomous.value!==!!node.autonomous)changes.autonomous=autonomous.value
 return changes
})
const valid=computed(()=>{
 if(props.busy||props.stale||checking.value||outdated.value)return false
 if(windowOnly)return validWindow.value&&windowValue.value!==(node.window||'')
 if(type==='rewind')return true
 return Object.keys(patch.value).length&&Object.values(patch.value).every(v=>typeof v!=='string'||v.trim())
})
const approvalCount=computed(()=>preview.value?.filter(item=>item.approved).length||0)
const controller=new AbortController()
onBeforeUnmount(()=>controller.abort())
async function inspect(){
 if(!valid.value)return
 checking.value=true
 failure.value=''
 try{
   const payload={nodeId:node.id,...(type==='change'?{patch:patch.value}:{})}
   const {affected}=await workflowApi.impact(run,payload,controller.signal)
   if(controller.signal.aborted)return
   if(!Array.isArray(affected)||!affected.every(id=>nodeById(run,id)))throw new Error('影响范围已变化，请刷新流程重新核对。')
   const rows=affected.map(id=>{
    const def=nodeById(run,id),state=run.nodes[id]
    const optional=id!==node.id&&state.status==='done'&&state.receipt?.outcome==='pass'
    return {id,def,state,optional,approved:state.approval?.outcome==='approve',pending:!state.attempt||state.status==='skipped'}
   })
   selected.value=rows.filter(x=>x.optional).map(x=>x.id)
   preview.value=rows
   nextTick(()=>panel.value?.top())
 }catch(e){failure.value=messageOf(e);outdated.value=e.status===409}
 finally{checking.value=false}
}
function submit(){
 if(!valid.value)return
 const cmd={nodeId:node.id,type}
 if(windowOnly)cmd.window=windowValue.value
 else{
   if(type==='change')cmd.patch=patch.value
   if(preview.value.length){
    cmd.selected=preview.value.filter(x=>x.id===node.id||selected.value.includes(x.id)||!x.optional&&!x.pending&&x.def.kind!=='human').map(x=>x.id)
    cmd.review=review.value
    if(note.value.trim())cmd.note=note.value.trim()
   }
 }
 emit('submit',cmd)
}
function back(){
 if(preview.value){
  preview.value=null
  nextTick(()=>panel.value?.top())
 }else emit('close')
}
</script>
<template>
 <FlowDialog ref="panel" :title="preview?'核对影响范围':actionNames[type]" :busy="busy" @close="$emit('close')">
  <div class="wf-stack">
   <div><h3>{{node.name}}</h3><small>{{run.id}} · 修订 {{run.revision}}</small></div>
   <template v-if="windowOnly">
    <div class="wf-note">调整本次流程节点的启动时段，关联定时任务由流程同步。原有确认与其他流程保持不变。</div>
    <label class="wf-check"><input v-model="limited" type="checkbox" :disabled="busy"/>限制启动时段（北京时间）</label>
    <div v-if="limited" class="times">
     <label class="wf-field">开始<input v-model="start" class="wf-input" type="time" :disabled="busy"/></label>
     <label class="wf-field">{{end<start?'次日结束':'结束'}}<input v-model="end" class="wf-input" type="time" :disabled="busy"/></label>
    </div>
    <small v-if="!validWindow" role="alert">请设置不同的开始和结束时间。</small>
    <small v-else>原时段 {{node.window||'不限'}} → {{windowValue||'不限'}}。若节点现已就绪，可能马上开始。</small>
   </template>
   <template v-else-if="!preview">
    <template v-if="type==='change'">
     <p class="wf-note">调整仅写入本次个人副本，不会更改原模板。<span v-if="node.ref">改指令、产物或验收条件后，此节点会解除公共引用。</span></p>
     <label v-for="f in fields" :key="f.key" class="wf-field">{{f.label}}
       <input v-if="f.input" v-model="edits[f.key]" class="wf-input" :disabled="checking"/>
       <textarea v-else v-model="edits[f.key]" class="wf-input" :rows="f.key==='prompt'?4:2" :disabled="checking"/>
     </label>
     <label v-if="modelNode" class="wf-check"><input v-model="autonomous" type="checkbox" :disabled="checking"/>自主执行。先查已有约定，遇到不可替代的决定再转人工。</label>
    </template>
    <div v-else class="wf-note warn">从此节点重新执行。先核对现场，回退不会自动撤销已写入的代码、数据或发布。</div>
   </template>
   <template v-else>
    <details v-if="type==='change'" class="wf-fold" open>
     <summary>本次变更 · {{Object.keys(patch).length}} 项</summary>
     <div v-for="(v,key) in patch" :key="key" class="diff">
      <b>{{fields.find(f=>f.key===key)?.label||'自主执行'}}</b>
      <p class="wf-prose before">{{key==='autonomous'?(node.autonomous?'开启':'关闭'):node[key]||'未设置'}}</p>
      <p class="wf-prose after">{{key==='autonomous'?(v?'开启':'关闭'):v}}</p>
     </div>
    </details>
    <template v-if="preview.length">
     <div class="wf-note warn">本次调整不会撤销已有外部操作。未选重跑的旧结果标为待核实，在确认沿用或补跑前，依赖这些结果的节点将等待。</div>
     <div v-if="approvalCount" class="wf-stack options">
       <b>已通过的确认 · {{approvalCount}} 项</b>
       <label class="wf-check"><input v-model="review" type="radio" :value="true" :disabled="busy"/>重新确认</label>
       <label class="wf-check"><input v-model="review" type="radio" :value="false" :disabled="busy"/>保留原确认，记录本次沿用决定</label>
     </div>
     <div class="wf-stack options">
       <b>受影响的节点 · {{preview.length}} 项</b>
       <div v-for="item in preview" :key="item.id" class="wf-row">
        <label v-if="item.optional" class="wf-check">
         <input v-model="selected" type="checkbox" :value="item.id" :disabled="busy"/>
         <span>{{item.def.name}}</span>
        </label>
        <span v-else>{{item.def.name}}</span>
        <small class="wf-right">{{stateText(item.state,item.def)}} · {{item.pending?'按新要求执行':item.approved&&item.def.kind==='human'?(review?'重新确认':'沿用原确认'):!item.optional?'重新执行':selected.includes(item.id)?'重跑':'待核实'}}</small>
       </div>
     </div>
     <label class="wf-field">重跑意见（可选）
       <textarea v-model="note" class="wf-input" :disabled="busy" placeholder="发送给重新执行的节点，并记入流程记录"/>
     </label>
    </template>
    <div v-else class="wf-note">此变更不影响已有结果。</div>
   </template>
  </div>
  <template #footer>
    <div v-if="failure||error" class="wf-note bad failure" role="alert">{{failure||error}}</div>
    <button type="button" class="wf-btn" :disabled="busy" @click="back">{{preview?'返回':'取消'}}</button>
    <button v-if="stale||outdated" type="button" class="wf-btn primary" @click="$emit('refresh')">刷新并重新核对</button>
    <button v-else-if="!windowOnly&&!preview" type="button" class="wf-btn primary" :disabled="!valid" @click="inspect">{{checking?'正在核对…':'核对影响'}}</button>
    <button v-else type="button" class="wf-btn primary" :disabled="!valid" @click="submit">{{busy?'正在处理…':windowOnly?'保存时段':type==='change'?'确认变更':'确认重跑'}}</button>
  </template>
 </FlowDialog>
</template>
<style scoped>
.options{gap:9px;font-size:13px}
.diff b{display:block;margin:8px 0 4px}
.diff p{padding:5px 8px;max-height:104px;overflow:auto}
.before{background:var(--wf-bad);text-decoration:line-through;text-decoration-color:var(--bh-danger)}
.after{background:var(--wf-good)}
.times{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.failure{width:100%}
</style>
