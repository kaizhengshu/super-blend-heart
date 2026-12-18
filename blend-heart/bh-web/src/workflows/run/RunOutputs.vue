<script setup>
import {computed,ref,watch} from 'vue'
import {Document,ArrowLeft,FolderOpened} from '@element-plus/icons-vue'
import {outputsOf,filterOutput} from '../shared/artifacts.js'
import FlowSearch from '../shared/FlowSearch.vue'
import {useQuery} from '../shared/useQuery.js'
import {useReadingPosition} from '../shared/useReadingPosition.js'
import OutputReader from './OutputReader.vue'

const props=defineProps({run:{type:Object,required:true}})
defineEmits(['select','report'])
const query=ref(''),holder=ref()
const file=useQuery('file')
const all=computed(()=>outputsOf(props.run))
const sets=computed(()=>{
 const q=query.value.trim().toLowerCase()
 const byNode=new Map()
 for(const item of all.value){
   if(!filterOutput(item,q))continue
   const {id,name}=item.node
   if(!byNode.has(id))byNode.set(id,{key:id,label:name,items:[]})
   byNode.get(id).items.push(item)
 }
 return [...byNode.values()]
})
// An unavailable file moves groups. Keep its error and retry control visible.
const initialKey=ref('')
const selection=computed(()=>{
 if(file.value)return all.value.find(x=>x.key===file.value)
 return sets.value.flatMap(s=>s.items).find(x=>x.key===initialKey.value)||sets.value.flatMap(s=>s.items).find(i=>i.file&&!i.historical)||sets.value[0]?.items[0]
})
watch(selection,item=>{if(item&&!file.value)initialKey.value=item.key},{immediate:true})
const related=computed(()=>all.value.filter(x=>x.key!==selection.value?.key&&x.node.id===selection.value?.node.id))
useReadingPosition(holder,()=>props.run.id+':directory')
</script>
<template>
 <section class="wf-card outputs" :class="{reading:!!file}">
  <aside>
   <div class="search"><FlowSearch v-model="query" placeholder="查找文件、节点或分支"/></div>
   <div ref="holder" class="directory">
    <details v-for="g in sets" :key="g.key" :open="g.items.includes(selection)||!!query">
     <summary><span>{{g.label}}</span><small>{{g.items.filter(i=>i.file).length||'待交'}}</small></summary>
     <button v-for="item in g.items" :key="item.key" type="button" :data-file-key="item.key" :aria-pressed="selection?.key===item.key" @click="file=item.key">
      <Document class="wf-icon"/>
      <span class="wf-flex">
       <b class="wf-cut" :title="item.file?.name||item.name">{{item.name}}</b>
       <small class="wf-cut">{{[item.label,...item.details.slice(1)].join(' · ')}}<span v-if="item.historical"> · 第 {{item.attempt.attempt}} 次</span></small>
      </span>
     </button>
    </details>
    <div v-if="!sets.length" class="wf-blank">{{query?'没有匹配的文件':'没有文件记录'}}</div>
   </div>
   <div class="report"><button type="button" class="wf-btn" @click="$emit('report')">查看流程报告</button></div>
  </aside>
  <div class="reader">
   <button type="button" class="wf-btn small link back" @click="file=''"><ArrowLeft/>返回产物目录</button>
   <OutputReader v-if="selection" :key="selection.key" :item="selection" :versions="related" @select="$emit('select',$event)" @file="file=$event"/>
   <div v-else class="wf-blank">
    <FolderOpened class="wf-icon"/>
    <b>{{file?'未找到这份产物':'暂无可阅读的产物'}}</b>
    <button v-if="file" type="button" class="wf-btn" @click="file=''">返回目录</button>
    <span v-else>产物随节点回执更新，可先查看流程报告。</span>
   </div>
  </div>
 </section>
</template>
<style scoped>
.outputs{height:100%;min-height:0;display:grid;grid-template-columns:clamp(230px,26%,330px) minmax(0,1fr);grid-template-rows:minmax(0,1fr);overflow:hidden;container-type:inline-size}
aside{min-height:0;overflow:hidden;display:grid;grid-template-rows:auto minmax(0,1fr) auto;border-right:1px solid var(--bh-line)}
.search{padding:12px 12px 4px}
.search .wf-search{width:100%}
.report{border-top:1px solid var(--bh-line);padding:10px 12px}
.report .wf-btn{width:100%}
.directory{overflow:auto;padding:6px 8px 20px}
.directory summary{cursor:pointer;padding:10px 8px;font-size:14px;font-weight:600;overflow-wrap:anywhere}
.directory summary small{float:right;font-weight:400;color:var(--wf-muted)}
.directory details{border-bottom:1px solid var(--bh-line);padding-bottom:3px}
.directory summary:hover,.directory details[open] summary{color:var(--wf-brand)}
.directory details button{margin-left:16px;width:calc(100% - 16px);padding:7px 8px}
.directory button b{font-size:13px;font-weight:500}
.directory button{display:flex;width:100%;text-align:left;align-items:flex-start;gap:8px;padding:9px 10px;background:none;border:none;border-radius:var(--bh-radius-sm)}
.directory button:hover{background:var(--wf-sky)}
.directory button[aria-pressed=true]{background:var(--bh-primary-soft);color:var(--wf-accent)}
.directory button b{font-size:13px}
.directory button small{margin-top:3px}
.directory .wf-icon{margin-top:2px;color:var(--wf-muted)}
.reader{min-height:0;overflow:hidden;display:flex;flex-direction:column}
.reader .back{display:none}
@container(max-width:680px){
 aside,.reader{grid-column:1/-1;border:none}
 .outputs.reading aside,.outputs:not(.reading) .reader{display:none}
 .reader .back{display:inline-flex;align-self:flex-start;margin:5px 8px}
}
</style>
