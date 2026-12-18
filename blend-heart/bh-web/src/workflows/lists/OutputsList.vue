<script setup>
import DocumentOpenLink from '../shared/DocumentOpenLink.vue'
import {computed,ref,watch} from 'vue'
import {RouterLink} from 'vue-router'
import OutputComparison from './OutputComparison.vue'
import {Document,FolderOpened,ArrowRight,CopyDocument,Check} from '@element-plus/icons-vue'
import {dateOf,detailPath,titleOf} from '../present.js'
import {groups,filterOutput,matchRun,outputsOf,outputIdentity,requestScope} from '../shared/artifacts.js'
import {useQuery} from '../shared/useQuery.js'
import {useListPaging} from '../shared/useListPaging.js'
import ListPager from '../shared/ListPager.vue'
import FlowSearch from '../shared/FlowSearch.vue'

const props=defineProps({runs:{type:Array,required:true}})
const query=useQuery('q','',[],['outputPage']),filter=useQuery('state','all',['all',...Object.keys(groups)],['outputPage'])
const all=computed(()=>props.runs.flatMap(outputsOf))
const choosing=ref(false),reading=ref(false),keys=ref([])
const index=computed(()=>new Map(all.value.map(item=>[outputIdentity(item),item])))
const selected=computed(()=>keys.value.map(key=>index.value.get(key)).filter(Boolean))
const first=computed(()=>selected.value[0])
const eligible=item=>!!item.file&&(!first.value||requestScope(first.value)===requestScope(item))
const picked=item=>keys.value.includes(outputIdentity(item))
function toggle(item){
 if(!eligible(item))return
 const key=outputIdentity(item)
 if(picked(item))keys.value=keys.value.filter(id=>id!==key)
 else keys.value.push(key)
}
function cancel(){
 reading.value=false
 choosing.value=false
 keys.value=[]
}
watch(index,()=>{
 // New reports never replace the particular attempts that the user chose.
 const valid=selected.value.filter(eligible).map(outputIdentity)
 if(valid.length!==keys.value.length){
  reading.value=false
  keys.value=valid
 }
})
const rows=computed(()=>all.value.filter(item=>{
 const q=query.value.trim().toLowerCase()
 return (filter.value==='all'?item.file:item.group===filter.value) && (matchRun(item.run,q)||filterOutput(item,q))
}))
const {listStart,pageCount,pageNumber,visibleRows,go}=useListPaging(rows,'outputPage')
</script>
<template>
 <div ref="listStart" class="wf-row between list-start" tabindex="-1">
  <select v-model="filter" class="wf-input filter" aria-label="产物状态"><option value="all">已提交的全部产物</option><option v-for="(group,key) in groups" :key="key" :value="key">{{group.label}}</option></select>
  <div class="wf-row tools">
   <FlowSearch v-model="query" placeholder="查找需求、文件、节点或分支"/>
   <button v-if="!choosing" type="button" class="wf-btn" @click="choosing=true"><CopyDocument/>选择合看</button>
  </div>
 </div>
 <div v-if="choosing" class="wf-row picker wf-card">
  <div class="wf-flex">
   <b>{{first?'已选 '+selected.length+' 份':'选择同一需求下的文件'}}</b>
   <small v-if="first" class="wf-cut">需求 · {{first.run.inputs?.requestId||first.run.id}}　仅可追加同一需求的产物</small>
   <small v-else>至少勾选两份，合看不会改变归属或验收结果。</small>
  </div>
  <button v-if="selected.length" type="button" class="wf-btn link small" @click="keys=[]">清空</button>
  <button type="button" class="wf-btn" @click="cancel">取消合看</button>
  <button type="button" class="wf-btn primary" :disabled="selected.length<2" @click="reading=true">合看 {{selected.length}} 份</button>
 </div>
 <OutputComparison v-if="reading&&selected.length>1" :items="selected" @close="reading=false"/>
 <section v-if="rows.length" class="wf-card list">
   <div v-for="item in visibleRows" :key="outputIdentity(item)" class="output-row">
   <component :is="choosing?'button':RouterLink"
     :data-output="item.key" :data-source-run="item.run.id" class="output"
     v-bind="choosing?{type:'button',disabled:!eligible(item),'aria-pressed':picked(item),onClick:()=>toggle(item)}:{to:{path:detailPath(item.run.id),query:{tab:'outputs',file:item.key}}}">
     <span v-if="choosing" class="choose" aria-hidden="true"><Check v-if="picked(item)"/></span>
     <Document v-else class="wf-icon large"/>
     <div class="info">
      <b class="wf-cut" :title="item.name">{{item.name}}</b>
      <small class="wf-cut">{{item.details.join(' · ')}}</small>
     </div>
     <div class="source">
      <div class="wf-cut">{{titleOf(item.run)}}</div>
      <small class="wf-cut" :title="item.run.id">{{item.run.inputs?.requestId||item.run.id}}<template v-if="item.run.inputs?.requestId&&item.run.inputs.requestId!==item.run.id"> · {{item.run.id.slice(-8)}}</template></small>
     </div>
     <span class="wf-pill" :data-tone="groups[item.group].tone">{{item.label}}</span>
     <small class="date">{{dateOf(item.attempt.at||item.run.updatedAt)}}</small>
     <ArrowRight v-if="!choosing" class="wf-icon"/>
   </component>
   <DocumentOpenLink v-if="!choosing" :item="item" compact/>
   </div>
   <ListPager label="产物列表分页" page-label="产物页码" unit="份" :count="rows.length" :pages="pageCount" :page="pageNumber" @go="go"/>
 </section>
 <section v-else class="wf-card wf-blank">
  <FolderOpened class="wf-icon"/><b>暂无符合条件的产物</b>
  <span>切换状态到「待交」可查看预期产物。</span>
 </section>
</template>
<style scoped>
.wf-input.filter{width:auto;padding-block:7px;font-size:13px}
.list{overflow:hidden}
.list-start{scroll-margin-top:12px}
.picker{padding:11px 15px;background:var(--wf-sky);font-size:14px;position:sticky;top:6px;z-index:1}
.picker small{display:block;margin-top:2px}
.tools{min-width:0}
button.output{border:0;width:100%;text-align:left;background:none}
button.output[aria-pressed=true]{background:var(--wf-sky)}
button.output:disabled{opacity:.5;background:none}
.choose{width:17px;height:17px;border:1px solid var(--wf-bd);border-radius:4px;display:grid;place-items:center}
.choose svg{width:14px;height:14px}
button[aria-pressed=true] .choose{border-color:var(--wf-brand);background:var(--wf-brand);color:white}
.output{display:grid;align-items:center;grid-template-columns:auto minmax(0,1.5fr) minmax(0,1fr) 110px 96px auto;gap:14px;padding:14px 19px;color:var(--bh-ink)}
.output-row{display:flex;align-items:center;gap:4px;padding-right:8px}
.output-row>.output{flex:1;min-width:0}
.output-row+.output-row{border-top:1px solid var(--bh-line)}
.output:hover{background:var(--wf-sky);text-decoration:none}
.output .wf-icon{color:var(--wf-accent)}
.info,.source{min-width:0}
.source{font-size:13px}
.wf-pill{justify-self:start}
@media(min-width:901px) and (max-width:1050px),(max-width:780px){
 .output{grid-template-columns:minmax(0,1fr) auto;gap:7px 12px;padding:13px}
 .output .wf-icon,.source small{display:none}
 button.output{grid-template-columns:auto minmax(0,1fr) auto}
 button.output .choose{grid-row:1 / 3}
 button.output .source small{display:block}
 .picker .wf-flex{flex-basis:100%}
 .tools{width:100%}
 .tools .wf-search{flex:1;min-width:0}
 .source{grid-row:2;color:var(--wf-muted)}
 .date{grid-row:2}
}
</style>
