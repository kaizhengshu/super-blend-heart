<script setup>
import {computed,ref} from 'vue'
import {workflowApi,messageOf} from '../client.js'
import {ArrowRight,Timer,FolderOpened} from '@element-plus/icons-vue'
import {nodesOf,phases,titleOf,dateOf,detailPath,batchPath,topicPath} from '../present.js'
import {matchRun} from '../shared/artifacts.js'
import {useQuery} from '../shared/useQuery.js'
import FlowStatus from '../shared/FlowStatus.vue'
import FlowSearch from '../shared/FlowSearch.vue'

const props=defineProps({runs:{type:Array,required:true},mode:{type:String,required:true}})
const emit=defineEmits(['refresh'])
const query=useQuery('q')
const busy=ref(false),feedback=ref(null)
async function immediate(run,node){
 if(busy.value)return
 busy.value=true
 feedback.value=null
 try{
   const result=await workflowApi.command(run,{type:'immediate',nodeId:node.id})
   const current=result.run.nodes[node.id]
   feedback.value={message:node.name+' · '+(current.attempt>run.nodes[node.id].attempt?'已发起本次执行':current.reason||'已重新检查启动条件')}
 }catch(e){feedback.value={message:messageOf(e),error:true}}
 finally{busy.value=false;emit('refresh')}
}
const jobs=computed(()=>props.mode==='jobs')
const groups=computed(()=>{
 const q=query.value.trim().toLowerCase()
 return props.runs.map(run=>{
  const rows=[]
  if(jobs.value&&run.scheduleId){
    rows.push({id:run.scheduleId,label:'流程唤醒',when:run.nextWakeAt?dateOf(run.nextWakeAt):''})
  }
  for(const node of nodesOf(run.template)){
    const state=run.nodes[node.id]
    if(!state)continue
    const {jobId,runId,topicId}=state.execution||{}
    const schedule=run.schedules?.find(s=>s.nodeId===node.id)
    const id=jobs.value?schedule?.id||jobId:topicId
    if(!id&&!(jobs.value&&node.window&&!['done','skipped'].includes(state.status)))continue
    const when=state.dueAt?dateOf(state.dueAt)+' 可启动':node.window
    rows.push({id,label:node.name,node,state,when,schedule,to:jobs.value?(runId?batchPath(runId):null):topicPath(id)})
  }
  const matches=matchRun(run,q)?rows:rows.filter(row=>[row.id,row.label,row.node?.systemId,row.state?.execution?.runId].join(' ').toLowerCase().includes(q))
  return {run,rows:matches}
 }).filter(g=>g.rows.length)
})
</script>
<template>
 <div class="wf-row between">
   <div class="wf-row">
    <span class="wf-meta">{{jobs?'在流程节点中改时或提前执行。时间为北京时间。':'按流程归集开题，同一节点下的多个阶段共用一个入口。'}}</span>
    <router-link :to="jobs?'/batch/jobs':'/pack/topics'">{{jobs?'独立定时任务':'普通研发任务'}} ↗</router-link>
   </div>
   <FlowSearch v-model="query" :placeholder="jobs?'查找流程、节点、任务编号':'查找流程、节点、开题编号'"/>
 </div>
 <div v-if="feedback" class="wf-note" role="status" :class="feedback.error?'bad':'good'">{{feedback.message}}</div>
 <section v-if="groups.length" class="wf-card groups">
  <details v-for="{run,rows} in groups" :key="run.id" :open="runs.length===1">
   <summary :data-group="run.id">
    <ArrowRight class="wf-icon"/>
    <span class="wf-flex"><b class="wf-cut">{{titleOf(run)}}</b><small class="wf-cut">{{run.template.name}} · {{run.id}}</small></span>
    <span class="wf-meta">{{rows.length}} 项</span>
    <FlowStatus :state="run"/>
   </summary>
   <div v-for="{node,state,id,label,when,schedule,to} in rows" :key="node?.id||'@wake'" class="entry">
    <span><strong>{{label}}</strong><small v-if="jobs&&schedule&&schedule.status!=='synced'" class="window problem">{{schedule.status==='conflict'?'定时设置冲突':'待同步'}}</small><small v-if="state?.phase"> · {{phases[state.phase]}}</small><small v-if="jobs&&when" class="window">{{when}}</small></span>
    <FlowStatus :state="state||run" :node="node"/>
    <span>
      <code v-if="id">{{id}}</code>
      <small v-else>等待流程派工</small>
    </span>
    <div class="wf-row links">
     <button v-if="jobs&&node&&run.controls?.nodes?.[node.id]?.includes('immediate')" type="button" class="wf-btn small" :disabled="busy" @click="immediate(run,node)">立即执行</button>
     <router-link v-if="to" :to="to">{{jobs?'执行记录':'查看开题'}} ↗</router-link>
     <router-link :to="{path:detailPath(run.id),query:{node:node?.id}}">{{node?jobs&&schedule?.status==='conflict'?'核对时段':'查看节点':'查看流程'}}</router-link>
    </div>
   </div>
  </details>
 </section>
 <section v-else class="wf-card wf-blank">
  <component :is="jobs?Timer:FolderOpened" class="wf-icon"/>
  <b>{{query?'未找到符合条件的任务':jobs?'没有流程定时任务':'还没有流程开题'}}</b>
  <button v-if="query" type="button" class="wf-btn" @click="query=''">清除搜索</button>
 </section>
</template>
<style scoped>
.groups{overflow:hidden}
.groups details+details{border-top:1px solid var(--bh-line)}
.groups summary{display:flex;align-items:center;gap:14px;list-style:none;padding:14px 17px}
summary:hover{background:var(--wf-sky)}
summary::-webkit-details-marker{display:none}
summary svg{transition:transform .18s;color:var(--wf-muted)}
details[open] summary svg{transform:rotate(90deg)}
.entry{display:grid;grid-template-columns:minmax(125px,1fr) 100px minmax(0,1.2fr) auto;align-items:center;gap:12px;padding:13px 17px 13px 48px;border-top:1px solid var(--bh-line);background:var(--bh-paper)}
.entry .wf-pill{justify-self:start}
.entry code{font-size:12px;color:var(--wf-muted)}
.window{display:block;color:var(--wf-muted)}.window.problem{color:var(--bh-danger)}
.links,.wf-row a{font-size:13px}
@media(min-width:901px) and (max-width:1110px),(max-width:790px){
 .entry{grid-template-columns:minmax(0,1fr) auto;padding:13px;gap:9px}
 .entry .wf-pill{justify-self:end}
 .links{justify-content:flex-end}
 .groups summary{gap:9px;padding:12px}
}
@media(max-width:480px){.entry>span:nth-child(3),.links{grid-column:1/-1}.groups summary .wf-meta{display:none}}
</style>
