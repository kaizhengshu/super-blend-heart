<script setup>
import {computed,nextTick,ref} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {ArrowRight,FolderOpened,Search} from '@element-plus/icons-vue'
import {attention,pendingIssue,isClosed,detailPath,nextStep,dateOf,titleOf,progress} from '../present.js'
import {matchRun} from '../shared/artifacts.js'
import FlowSearch from '../shared/FlowSearch.vue'
import FlowStatus from '../shared/FlowStatus.vue'

const props=defineProps({runs:{type:Array,required:true}})
const filters={all:'全部',todo:'待我处理',running:'进行中',finished:'已结束'}
const route=useRoute(),router=useRouter()
const listStart=ref()
const pageSize=30
const update=patch=>router.replace({path:route.path,query:{...route.query,...patch}})
const filter=computed({
 get:()=>typeof route.query.filter==='string'&&Object.hasOwn(filters,route.query.filter)?route.query.filter:'all',
 set:value=>update({filter:value==='all'?undefined:value,page:undefined})
})
const query=computed({
 get:()=>typeof route.query.q==='string'?route.query.q:'',
 set:value=>update({q:value||undefined,page:undefined})
})
const rows=computed(()=>{
 const q=query.value.trim().toLowerCase()
 return props.runs.map(run=>{
   const next=nextStep(run)
   const pending=attention(run)
   const to={path:detailPath(run.id),query:{node:pending[0]?.id}}
   const active=run.nodes[next?.id]
   const detail=pendingIssue(run)||(active?.dueAt?dateOf(active.dueAt)+' 可启动':next?.name||'查看流程')
   return {run,to,detail,next,pending,progress:progress(run)}
 }).filter(({run,next,pending})=>{
   if(filter.value==='todo'&&!pending.length&&!pendingIssue(run))return false
   if(filter.value==='running'&&isClosed(run))return false
   if(filter.value==='finished'&&!isClosed(run))return false
   return matchRun(run,q)||next?.name?.toLowerCase().includes(q)
 }).sort((a,b)=>Number(!!(b.pending.length||pendingIssue(b.run)))-Number(!!(a.pending.length||pendingIssue(a.run))))
})
const emptyMessage=computed(()=>!props.runs.length?'还没有发起过流程':filter.value==='todo'&&!query.value?'暂无待办':'没有匹配的流程')
const filterStatus=computed(()=>props.runs.length&&!rows.value.length?emptyMessage.value:'')
const pageCount=computed(()=>Math.max(1,Math.ceil(rows.value.length/pageSize)))
const pageNumber=computed(()=>{
 const raw=route.query.page
 const n=typeof raw==='string'&&/^[1-9][0-9]{0,6}$/.test(raw)?Number(raw):1
 return Math.min(n,pageCount.value)
})
const visibleRows=computed(()=>rows.value.slice((pageNumber.value-1)*pageSize,pageNumber.value*pageSize))
async function go(page){
 if(!Number.isSafeInteger(page)||page<1||page>pageCount.value||page===pageNumber.value)return
 await update({page:page===1?undefined:String(page)})
 await nextTick()
 listStart.value?.focus({preventScroll:true})
 listStart.value?.scrollIntoView({block:'start'})
}
const todo=computed(()=>props.runs.filter(r=>attention(r).length||pendingIssue(r)).length)
</script>
<template>
 <div ref="listStart" class="wf-row between list-start" tabindex="-1">
   <div class="wf-segment" role="group" aria-label="运行状态">
     <button v-for="(name,key) in filters" :key="key" type="button" :aria-pressed="filter===key" @click="filter=key">{{name}}<small v-if="key==='todo'&&todo"> {{todo}}</small></button>
   </div>
   <FlowSearch v-model="query" placeholder="查找标题、需求、模板或实例编号"/>
 </div>
 <span class="filter-status" role="status" aria-atomic="true">{{filterStatus}}</span>
 <section v-if="rows.length" class="wf-card runs">
  <header class="run-grid"><span>需求 / 模板</span><span>进度</span><span>状态</span><span>当前步骤</span><span>最近更新</span><span>产物</span></header>
  <div v-for="{run,to,detail,progress,pending} in visibleRows" :key="run.id" :data-run-id="run.id" class="run-grid run">
   <router-link :to="to" class="name">
    <b class="wf-cut" :title="titleOf(run)">{{titleOf(run)}}</b>
    <small class="wf-cut" :title="run.id">{{run.template.name}} · {{run.id}}</small>
   </router-link>
   <span class="progress">
    <progress :max="progress.total||1" :value="progress.completed" :aria-label="titleOf(run)+' 已完成节点数'"/>
    <small>{{progress.completed}} / {{progress.total}}</small>
   </span>
   <FlowStatus :state="run"/>
   <router-link class="step" :to="to" :class="{needs:pending.length||pendingIssue(run)}">
     <span class="wf-cut">{{detail}}</span><ArrowRight class="wf-icon"/>
   </router-link>
   <small class="time">{{dateOf(run.updatedAt)}}</small>
   <router-link class="output" :to="{path:detailPath(run.id),query:{tab:'outputs'}}" :title="titleOf(run)+' · 流程产物'" :aria-label="titleOf(run)+' · 流程产物'"><FolderOpened class="wf-icon"/></router-link>
  </div>
  <nav v-if="pageCount>1" class="pager wf-row" aria-label="运行记录分页">
   <small>共 {{rows.length}} 条</small>
   <button type="button" class="wf-btn small" :disabled="pageNumber===1" @click="go(pageNumber-1)">上一页</button>
   <select aria-label="页码" class="wf-input" :value="pageNumber" @change="go(Number($event.target.value))">
    <option v-for="n in pageCount" :key="n" :value="n">第 {{n}} / {{pageCount}} 页</option>
   </select>
   <button type="button" class="wf-btn small" :disabled="pageNumber===pageCount" @click="go(pageNumber+1)">下一页</button>
  </nav>
 </section>
 <section v-else class="wf-card wf-blank">
  <Search class="wf-icon"/><b>{{emptyMessage}}</b>
  <button v-if="runs.length" type="button" class="wf-btn" @click="$router.replace({path:$route.path})">查看全部</button>
  <router-link v-else to="/flows/templates" class="wf-btn primary">从模板发起</router-link>
 </section>
</template>
<style scoped>
.runs{overflow:hidden}
.list-start{scroll-margin-top:12px}
.filter-status{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.pager{justify-content:flex-end;gap:8px;flex-wrap:wrap;border-top:1px solid var(--bh-line);padding:12px 16px}
.pager small{margin-inline-end:auto}
.pager select{width:auto;min-width:0;font-size:13px;padding:5px}
.run-grid{display:grid;align-items:center;gap:12px;grid-template-columns:minmax(155px,1.9fr) minmax(96px,.65fr) 90px minmax(115px,1fr) 102px 32px;padding:16px 20px}
.run-grid>*{min-width:0}
header.run-grid{font-size:12px;background:var(--bh-surface-raised);font-weight:600;color:var(--wf-muted);padding-block:12px}
.run{position:relative;border-top:1px solid var(--bh-line);transition:background .14s}
.run:hover,.run:focus-within{background:var(--wf-sky)}
.name{color:var(--bh-ink)}
.name:hover{text-decoration:none}
.name:after{content:'';position:absolute;inset:0}
.name b{margin-bottom:4px;font-size:15px}
.progress{display:flex;gap:8px;align-items:center}
progress{height:6px;flex:1;min-width:22px;max-width:76px;appearance:none;border:0;border-radius:4px;color:var(--wf-brand);background:var(--bh-line)}
progress::-webkit-progress-bar{background:var(--bh-line);border-radius:4px}
progress::-webkit-progress-value{background:var(--wf-brand);border-radius:4px}
.progress small{white-space:nowrap}
.wf-pill,.step{justify-self:start}
.step,.output{display:inline-flex;align-items:center;font-size:13px;position:relative;gap:3px;color:var(--wf-muted);max-width:100%}
.output{height:32px;width:32px;justify-content:center;border-radius:var(--bh-radius-sm)}
.step.needs,.output:hover{color:var(--wf-accent);font-weight:600}
.output:hover{background:var(--bh-surface)}
.step svg{height:12px;width:12px}
@media(min-width:901px) and (max-width:1090px),(max-width:800px){
 .run-grid{grid-template-columns:minmax(0,1fr) auto 30px;padding:13px 15px;gap:9px 12px}
 header.run-grid{display:none}
 .run:first-of-type{border:0}
 .step{grid-column:1;grid-row:2}
 .time{grid-row:2;grid-column:2/4}
 .progress{display:none}
 .output{grid-column:3;grid-row:1}
}
</style>
