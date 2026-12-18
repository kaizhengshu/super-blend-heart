<script setup>
import {provide,computed,ref,shallowRef,watch,defineAsyncComponent} from 'vue'
import {useRoute,useRouter,onBeforeRouteLeave,onBeforeRouteUpdate} from 'vue-router'
import {Plus,Refresh,Grid,Clock,Search} from '@element-plus/icons-vue'
import {ElMessage,ElMessageBox} from 'element-plus'
import {fromTask} from '../workflows/designer/fromTask.js'
import {request,workflowApi} from '../workflows/client.js'
import {takeWorkflowRequest} from '../workflows/handoff.js'
import FlowDialog from '../workflows/shared/FlowDialog.vue'
import {nodesOf} from '../workflows/present.js'
import {useResource} from '../workflows/shared/useResource.js'
import FlowSearch from '../workflows/shared/FlowSearch.vue'
import LoadNotice from '../workflows/shared/LoadNotice.vue'
import MyNodes from '../workflows/designer/MyNodes.vue'
import TemplateImport from '../workflows/templates/TemplateImport.vue'
import TemplateCard from '../workflows/templates/TemplateCard.vue'
import TemplateLaunch from '../workflows/templates/TemplateLaunch.vue'
import '../workflows/workflow.css'

const LegacyTemplates=defineAsyncComponent(()=>import('../workflows/legacy/Templates.vue'))
const WorkflowDesigner=defineAsyncComponent(()=>import('../workflows/designer/WorkflowDesigner.vue'))
const PublicNodes=defineAsyncComponent(()=>import('../workflows/designer/PublicNodes.vue'))
const router=useRouter(),route=useRoute()
const editor=ref()
const requestText=ref(takeWorkflowRequest()),base=shallowRef(null),initialInstruction=ref('')
function transfer(){
 initialInstruction.value=requestText.value
 requestText.value=''
 edit(base.value)
 base.value=null
}
async function canLeave(){
 return (await editor.value?.canLeave?.())??true
}
onBeforeRouteLeave(canLeave)
onBeforeRouteUpdate(async(to,from)=>{
 if(to.query.tab===from.query.tab&&!to.query.new&&!to.query.launch)return
 if(!await canLeave())return false
 if(editing.value)cancelEditor()
 close()
})
const {value:catalog,loading,error,refresh}=useResource(workflowApi.catalog)
import {getDraft,submitDraft,changeDraft} from '../workflows/designer/proposals.js'
import {draftOf} from '../workflows/designer/editing.js'
const adopted=ref('')
provide('proposalQueue',{submit:body=>submitDraft(body,catalog.value),applied:id=>{adopted.value=id}})
const query=ref(''),filter=ref('all'),selected=shallowRef(null),highlight=ref('')
const viewing=ref(false)
const editing=ref(false),seed=shallowRef(null),inputs=shallowRef(null),original=shallowRef(null)
const tabs=computed(()=>[
 {key:'all',name:'全部',count:catalog.value.templates.length},
 {key:'team',name:'公司模板',count:catalog.value.templates.filter(t=>t.source==='team').length},
 {key:'personal',name:'个人模板',count:catalog.value.templates.filter(t=>t.source==='personal').length},
])
const category=ref('')
const categoryOf=t=>t.category||({'04-research':'需求与评审','02-review':'需求与评审','03-acceptance':'测试验收','05-verify-input':'文档处理','01-standard':'研发'})[t.id]||'其他'
const categories=computed(()=>[...new Set((catalog.value?.templates||[]).map(categoryOf))])
async function remove(t){
 try{
  await ElMessageBox.confirm('删除个人模板「'+t.name+'」？已有实例和产物会保留。','删除个人模板',{confirmButtonText:'删除',cancelButtonText:'取消',type:'warning'})
  await request('/templates/remove',{source:t.source,templateId:t.id,digest:t.digest})
  category.value=''
  await refresh()
  ElMessage.success('个人模板已移入回收目录')
 }catch(e){if(e?.message)ElMessage.error(e.message)}
}
const filtered=computed(()=>{
 const q=query.value.trim().toLowerCase()
 return (catalog.value?.templates||[]).filter(t=>(filter.value==='all'||t.source===filter.value)&&(!category.value||category.value===categoryOf(t))&&
  (!q||[t.name,t.description,t.id,...nodesOf(t).map(n=>n.name)].join(' ').toLowerCase().includes(q)))
})
function edit(template=null,input=null,detail=false){
 viewing.value=detail
 original.value=selected.value
 selected.value=null
 inputs.value=input
 seed.value=template
 editing.value=true
}
function reset(){
 category.value=''
 highlight.value=''
 query.value=''
 filter.value='all'
}
function close(){
 selected.value=null
 inputs.value=null
}
function cancelEditor(){
 adopted.value=''
 initialInstruction.value=''
 editing.value=false
 selected.value=original.value
 original.value=null
 seed.value=null
}
async function saved(template,launch=false){
 if(adopted.value&&template.source==='personal'){
  try{await changeDraft(adopted.value,'adopt',template.id)}
  catch{ElMessage.warning('模板已保存，未能更新草稿关联')}
 }
 cancelEditor()
 reset()
 filter.value=template.source
 highlight.value=template.id
 selected.value=launch?template:null
 if(!launch)inputs.value=null
 await refresh()
}
async function reload(){
 const t=selected.value
 const fresh=await refresh()
 if(!t||!fresh||t!==selected.value)return
 const next=fresh.templates.find(x=>x.id===t.id&&x.source===t.source)
 if(next)selected.value=next
}
function tab(value){router.replace({path:route.path,query:value?{tab:value}:{}})}
watch([()=>route.query,catalog],([q,list])=>{
 if(!list)return
 if(q.proposal){router.replace({path:'/flows/smart',query:q});return}
 if(q.adopt&&!editing.value){
   tab('')
   getDraft(q.adopt).then(job=>{
     if(editing.value||!job.proposal)return
     if(job.awaiting||job.status==='running')return ElMessage.warning('请先完成当前调整')
     edit({...draftOf(job.proposal.template),fromSmart:true})
     adopted.value=job.id
   }).catch(e=>ElMessage.error(e.message))
   return
 }
 if(q.edit&&!editing.value){
   const item=list.templates.find(t=>t.id===q.edit&&t.source==='personal')
   if(item)edit(item)
   else ElMessage.warning('关联的个人模板已不存在')
   tab('')
   return
 }
 if(q.task&&!editing.value){
  tab('')
  fromTask(list,q.task).then(report=>{
   if(!report||editing.value)return
   const {node,changes}=report
   edit({name:node.name,steps:[{nodes:[node]}]})
   ElMessage.info(changes.join(' '))
  }).catch(e=>ElMessage.error(e.message))
  return
 }
 if(q.new==='1'&&!editing.value){edit();tab('')}
 if(q.launch&&q.source){
  const t=list.templates.find(t=>t.id===q.launch&&t.source===q.source)
  if(t)selected.value=t
  tab('')
 }
},{immediate:true})
</script>
<template>
 <section class="wf wf-page">
  <LegacyTemplates v-if="route.query.tab==='legacy'"/>
  <LoadNotice v-else-if="!catalog" :loading="loading" :error="error" disabled-on404 @retry="refresh"/>
  <template v-else>
   <LoadNotice v-if="error" compact :error="error" @retry="refresh"/>
   <FlowDialog v-if="requestText" title="交给智能编排" @close="requestText=''">
    <div class="wf-stack">
     <label class="wf-field">基于哪个模板
      <select class="wf-input" v-model="base">
       <option :value="null">从空白起草个人模板</option>
       <option v-for="t in catalog.templates" :key="t.source+':'+t.id" :value="t">{{t.source==='team'?'公司':'个人'}} · {{t.name}} · v{{t.version}}</option>
      </select>
     </label>
     <label class="wf-field">从融融带入的需求<textarea class="wf-input" rows="4" v-model="requestText" readonly/></label>
     <small v-if="catalog.capabilities?.aiPropose">下一步可以修改要求。公司模板仅创建个人副本，生成提案前不会调用模型。</small>
     <p v-else class="wf-note warn" role="status">当前未配置智能编排，无法生成提案。可先复制需求，稍后再试。</p>
    </div>
    <template #footer>
     <button type="button" class="wf-btn" @click="requestText=''">取消</button>
     <button type="button" class="wf-btn primary" :disabled="!catalog.capabilities?.aiPropose" @click="transfer">核对要求</button>
    </template>
   </FlowDialog>

   <WorkflowDesigner v-if="editing" :key="String(viewing)" :detail="viewing" @copy="viewing=false" @start="cancelEditor();selected=$event"  ref="editor" :template="seed" :catalog="catalog" :initial-instruction="initialInstruction" @cancel="cancelEditor" @saved="saved($event)" @launch="saved($event,true)"/>
   <MyNodes v-else-if="route.query.tab==='mine'" :catalog="catalog" @changed="refresh" @cancel="tab('')"/>
   <PublicNodes v-else-if="route.query.tab==='public'" ref="editor" :catalog="catalog" @changed="refresh" @cancel="tab('')"/>
   <template v-else>
    <header class="wf-head">
      <div><h1>模板库</h1><p>选用公司模板，或复制为个人模板后调整。</p></div>
      <div class="wf-row">

       <router-link class="wf-btn" to="/flows/instances"><Clock/>运行记录</router-link>
       <button type="button" class="wf-btn" @click="tab('mine')">我的节点</button>
       <button type="button" class="wf-btn" @click="tab('public')"><Grid/>公共节点</button>
       <TemplateImport :catalog="catalog" @saved="saved($event)"/>
       <button type="button" class="wf-btn primary" @click="edit()"><Plus/>新建个人模板</button>
      </div>
    </header>
    <div class="wf-row between">
      <div class="wf-segment" role="group" aria-label="模板来源">
       <button v-for="t in tabs" :key="t.key" type="button" :aria-pressed="filter===t.key" @click="filter=t.key">{{t.name}} <small>{{t.count}}</small></button>
      </div>
      <div class="wf-row search">
       <select class="wf-input" style="width:auto" v-model="category" aria-label="模板分类"><option value="">全部分类</option><option v-for="c in categories" :key="c">{{c}}</option></select>
       <FlowSearch v-model="query" placeholder="查找模板、编号或节点"/>
       <button type="button" class="wf-btn icon" aria-label="刷新模板库" title="刷新模板库" :disabled="loading" @click="refresh"><Refresh/></button>
      </div>
    </div>
    <details v-if="catalog.issues?.length" class="wf-fold wf-note warn">
      <summary>有 {{catalog.issues.length}} 处模板或节点需要核对</summary>
      <p v-for="(issue,i) in catalog.issues" :key="i">{{issue}}</p>
    </details>
    <div v-if="filtered.length" class="library">
      <TemplateCard v-for="item in filtered" :key="item.source+':'+item.id" :item="item" :highlight="item.source==='personal'&&highlight===item.id" @view="edit(item,null,true)" @launch="selected=item" @edit="edit(item)" :category="categoryOf(item)" @remove="remove(item)"/>
    </div>
    <section v-else class="wf-card wf-blank">
      <Search class="wf-icon"/>
      <b>{{query?'没有匹配的模板':filter==='personal'?'还没有个人模板':'暂无可用模板'}}</b>
      <button v-if="query||category||filter!=='all'" type="button" class="wf-btn" @click="reset">查看全部</button>
      <span v-else>可以新建个人模板，或检查本机模板来源。</span>
    </section>

    <TemplateLaunch v-if="selected" :template="selected" :catalog="catalog" :seed="inputs" @close="close" @edit="edit(selected,$event)" @refresh="reload"/>
   </template>
  </template>
 </section>
</template>
<style scoped>
.search{flex-wrap:nowrap}.search .wf-search{width:min(292px,55vw)}.library{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,316px),1fr));gap:16px;align-items:stretch}
@media(max-width:640px){
 .search{width:100%;flex-wrap:nowrap}
 .search .wf-search{flex:1;min-width:0}
}
</style>
