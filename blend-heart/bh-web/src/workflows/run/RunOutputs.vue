<script setup>
import {computed,ref,watch} from 'vue'
import {Document,ArrowLeft,FolderOpened,Operation} from '@element-plus/icons-vue'
import {outputsOf,filterOutput,publishedHandoffs} from '../shared/artifacts.js'
import FlowSearch from '../shared/FlowSearch.vue'
import {useQuery} from '../shared/useQuery.js'
import {useReadingPosition} from '../shared/useReadingPosition.js'
import OutputReader from './OutputReader.vue'
import {phases} from '../present.js'

const props=defineProps({run:{type:Object,required:true}})
defineEmits(['select','report'])
const query=ref(''),holder=ref(),directoryClosed=ref(false),view=ref('all')
const file=useQuery('file')
const all=computed(()=>outputsOf(props.run))
const handoffs=computed(()=>publishedHandoffs(props.run,all.value))
const filteredHandoffs=computed(()=>{
 const q=query.value.trim().toLowerCase()
 return handoffs.value.filter(item=>!q||[item.node.name,item.slot.key,...item.files.map(({ref,source})=>source?.name||ref.relativePath||ref.name),item.slot.relativePath,...item.consumers.map(n=>n.name)].join(' ').toLowerCase().includes(q))
})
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
 if(view.value==='handoff')return filteredHandoffs.value.flatMap(item=>item.files).find(item=>item.source)?.source
 return sets.value.flatMap(s=>s.items).find(x=>x.key===initialKey.value)||sets.value.flatMap(s=>s.items).find(i=>i.file&&!i.historical)||sets.value[0]?.items[0]
})
watch(selection,item=>{if(item&&!file.value)initialKey.value=item.key},{immediate:true})
const related=computed(()=>all.value.filter(x=>x.key!==selection.value?.key&&x.node.id===selection.value?.node.id))
useReadingPosition(holder,()=>props.run.id+':directory')
</script>
<template>
 <section class="wf-card outputs" :class="{reading:!!file||directoryClosed,'directory-closed':directoryClosed}">
  <aside v-show="!directoryClosed">
   <div class="search">
    <nav v-if="handoffs.length" aria-label="产物目录范围" class="output-switch">
     <button type="button" class="wf-btn small" :aria-pressed="view==='all'" @click="view='all';file=''">全部产出</button>
     <button type="button" class="wf-btn small" :aria-pressed="view==='handoff'" @click="view='handoff';file=''">机器交接 · {{handoffs.length}}</button>
    </nav>
    <FlowSearch v-model="query" :placeholder="view==='all'?'查找文件、节点或分支':'查找交接文件或节点'"/>
   </div>
   <div ref="holder" class="directory">
    <template v-if="view==='handoff'">
     <div v-for="item in filteredHandoffs" :key="item.node.id+':'+item.slot.key" class="handoff-entry">
      <b>{{item.title}}<template v-if="item.slot.kind==='manifest' && item.files.length"> · {{item.files.length}} 份</template></b>
      <template v-for="{ref,source} in item.files" :key="ref.relativePath||ref.name">
       <button v-if="source" type="button" :aria-pressed="selection?.key===source.key" @click="file=source.key">
        <Document class="wf-icon"/>
        <span class="wf-flex"><b>{{source.name}}</b><small>第 {{ref.sourceAttempt}} 次</small></span>
       </button>
       <small v-else>{{ref.relativePath||ref.name}} · 版本不可读取</small>
      </template>
      <small>{{item.label}} · {{item.node.name}}<template v-if="item.slot.phase"> · {{phases[item.slot.phase]||item.slot.phase}}</template></small>
      <small>{{item.recipients.length?'接收：'+item.recipients.map(n=>n.name+'（'+n.status+'）').join('、'):'没有下游订阅'}}</small>
      <small v-if="item.issue">{{item.issue}}</small>

     </div>
     <div v-if="!filteredHandoffs.length" class="wf-blank">没有匹配的交接项</div>
    </template>
    <template v-else>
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
    </template>
   </div>
   <div class="report"><button type="button" class="wf-btn" @click="$emit('report')">查看流程报告</button></div>
  </aside>
  <div class="reader">
   <button type="button" class="wf-btn small link back" @click="directoryClosed=false;file=''"><ArrowLeft/>返回产物目录</button>
   <OutputReader v-if="selection" :key="selection.key" :item="selection" :versions="related" @select="$emit('select',$event)" @file="file=$event">
    <template #before-title><button type="button" class="wf-btn small icon directory-button" :aria-expanded="!directoryClosed" :aria-label="directoryClosed?'展开产物目录':'收起产物目录'" :title="directoryClosed?'展开产物目录':'收起产物目录'" @click="directoryClosed=!directoryClosed"><Operation/></button></template>
   </OutputReader>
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
.outputs{height:100%;min-height:0;display:grid;grid-template-columns:clamp(185px,21%,275px) minmax(0,1fr);grid-template-rows:minmax(0,1fr);overflow:hidden;container-type:inline-size}
.outputs.directory-closed{grid-template-columns:minmax(0,1fr)}
.outputs.directory-closed .reader{grid-column:1/-1}
aside{min-height:0;overflow:hidden;display:grid;grid-template-rows:auto minmax(0,1fr) auto;border-right:1px solid var(--bh-line)}
.search{padding:12px 12px 4px}
.search .wf-search{width:100%}
.output-switch{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:7px}.output-switch [aria-pressed=true]{background:var(--bh-primary-soft);color:var(--wf-accent)}
.handoff-entry{border-bottom:1px solid var(--bh-line);padding:7px 4px;overflow-wrap:anywhere}.handoff-entry>small,.handoff-entry>b{display:block;padding:0 8px}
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
 .reader :deep(.directory-button){display:none}
 .reader .back{display:inline-flex;align-self:flex-start;margin:5px 8px}
}
</style>
