<script setup>
import {computed,ref} from 'vue'
import {dateOf,nodeById} from '../present.js'
import {useReadingPosition} from '../shared/useReadingPosition.js'
import FlowSearch from '../shared/FlowSearch.vue'
const props=defineProps({run:{type:Object,required:true},nodeId:String})
defineEmits(['select'])
const holder=ref(),query=ref(''),filter=ref('all')
const filters={all:'全部',operator:'审批与变更',exception:'异常与恢复'}
const day=e=>dateOf(e.at).split(' ')[0]
function category(e){
 if(/fail|error|block|conflict|missed|reject/.test(e.type))return '异常'
 if(/approve|approval|decision|answer|verif|review|question/.test(e.type))return '确认'
 if(/change|loop|rewind|retry|resolve|reschedule|reconcil/.test(e.type))return '调整'
 if(/complete|publish/.test(e.type))return '完成'
 return '执行'
}
const events=computed(()=>{
 const q=query.value.trim().toLowerCase()
 return (props.run.events||[]).map((e,index)=>({...e,index,node:nodeById(props.run,e.nodeId)}))
  .filter(e=>!props.nodeId||e.nodeId===props.nodeId)
  .filter(e=>filter.value==='all'||(filter.value==='operator'?/approv|reject|decision|change|reschedule|verif|pause|stop|answer|rewind|extend|select|resolve|immediate/i:/fail|error|block|loop|conflict|retry|missed|reconcil|question|recover|resum/i).test(e.type))
  .filter(e=>!q||[e.node?.name,e.type,e.message,e.note,e.by].join(' ').toLowerCase().includes(q)).reverse()
})
useReadingPosition(holder,()=>props.run.id+':events:'+(props.nodeId||''))
</script>
<template>
 <section class="timeline" :class="{'wf-card full':!nodeId}">
   <div v-if="!nodeId" class="wf-row between tools">
    <div class="wf-segment">
     <button v-for="(v,k) in filters" :key="k" type="button" :aria-pressed="filter===k" @click="filter=k">{{v}}</button>
    </div>
    <FlowSearch v-model="query" placeholder="查找节点、操作或意见"/>
   </div>
   <div ref="holder" class="items">
    <template v-for="(e,i) in events" :key="e.index">
    <h4 v-if="!nodeId&&(!i||day(e)!==day(events[i-1]))">{{day(e)}}</h4>
    <article class="event" :data-category="category(e)">
     <div class="wf-row">
      <small :title="e.at">{{nodeId?dateOf(e.at):dateOf(e.at).split(' ').at(-1)}}</small>
      <b class="category">{{category(e)}}</b>
      <button v-if="e.node&&!nodeId" type="button" class="name" @click="$emit('select',e.node.id)">{{e.node.name}}</button>
      <small v-if="e.by">{{e.by}}</small>
      <small v-if="e.attempt">第 {{e.attempt}} 次执行</small>
     </div>
     <details v-if="e.message?.length>140"><summary>{{e.message.slice(0,90)}}… 展开</summary><p class="wf-prose">{{e.message}}</p></details>
     <p v-else class="wf-prose">{{e.message}}</p>
     <p v-if="e.note&&!e.message?.includes(e.note)" class="wf-prose note">{{e.note}}</p>
     <small v-if="e.selected?.length">重做 · {{e.selected.map(id=>nodeById(run,id)?.name||id).join('、')}}</small>
     <details v-if="e.decisions?.length"><summary>查看逐项依据 · {{e.decisions.length}}</summary>
       <p v-for="row in e.decisions" :key="row.nodeId" class="note"><strong>{{nodeById(run,row.nodeId)?.name}} · {{row.action==='redo'?'重做':'待核实'}}</strong>　{{row.reason}}</p>
     </details>
    </article>
    </template>
    <div v-if="!events.length" class="wf-blank">{{query?'没有匹配记录':'暂无记录'}}</div>
   </div>
 </section>
</template>
<style scoped>
.full{height:100%;min-height:0;overflow:hidden;display:grid;grid-template-rows:auto minmax(0,1fr)}
.full .items{overflow:auto;padding:18px 22px}
.tools{padding:13px 16px;border-bottom:1px solid var(--bh-line)}
.event{position:relative;padding:0 0 18px 18px;border-left:1px solid var(--bh-line);margin-left:5px}
.event::before{content:'';width:8px;height:8px;background:var(--wf-bd);border-radius:50%;position:absolute;left:-4.5px;top:6px}
.event:first-child::before{background:var(--wf-brand);box-shadow:0 0 0 4px var(--bh-primary-soft)}
.event:last-child{border-left-color:transparent}
.event p{margin-top:5px}
.event .name{border:0;border-radius:5px;background:var(--wf-sky);color:var(--wf-accent);font-weight:600;font-size:12px}
.event .note{padding:7px 10px;border-radius:var(--bh-radius-sm);background:var(--bh-surface-raised)}
.items h4{font-size:14px;padding:12px 0 14px}
.event{--accent:var(--wf-accent);padding-bottom:22px;overflow-wrap:anywhere}
.event[data-category="异常"]{--accent:#c46021}
.event[data-category="完成"]{--accent:#148465}
.event[data-category="调整"]{--accent:#9164cc}
.event::before,.event:first-child::before{background:var(--accent)}
.category{font-size:12px;color:var(--accent);padding:2px 7px;background:color-mix(in srgb,var(--accent) 9%,transparent);border-radius:5px}
.event p,.event details{line-height:1.75;font-size:14px;margin-top:7px;max-width:80ch}
.event summary{cursor:pointer;color:var(--wf-muted)}
.full .event{padding:0 0 18px 24px;margin-bottom:0}
.full .event:after{content:'';display:block;border-bottom:1px solid var(--bh-line);margin-top:16px}
.full .items{padding-inline:clamp(15px,4vw,52px)}
</style>
