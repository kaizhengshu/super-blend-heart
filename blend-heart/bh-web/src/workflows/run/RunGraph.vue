<script setup>
import {computed,nextTick,onBeforeUnmount,onMounted,ref,useId,watch} from 'vue'
import {ZoomIn,ZoomOut,FullScreen,Aim,RefreshLeft} from '@element-plus/icons-vue'
import {layout} from './layout.js'
import {graphRunning,graphEdgeTone} from './graphMotion.js'
import {kindOf,nextStep,nodeById,toneOf,loopModes,loopDestination,loopProgressLabel} from '../present.js'
import NodeIcon from '../shared/NodeIcon.vue'
import FlowStatus from '../shared/FlowStatus.vue'

const props=defineProps({run:{type:Object,required:true},selected:String,stale:Boolean})
const emit=defineEmits(['select'])
const holder=ref(),sheet=ref()
const markerId=useId()
const lw=ref(880),lh=ref(640),zoom=ref(null)
const drawing=computed(()=>layout(props.run.template.steps,lw.value,lh.value))
const scale=computed(()=>zoom.value||Math.max(.78,Math.min(1,lw.value/drawing.value.width,lh.value/drawing.value.height)))
const order=computed(()=>new Map(drawing.value.cards.map(({node},i)=>[node.id,i])))
const active=computed(()=>nextStep(props.run))
const hoverLoop=ref(),focusLoop=ref()
// Use plan order, not visual order. A repair-only slot is displayed to the
// right of its check, while a multi-step return includes all parallel siblings.
const scope=computed(()=>{
 const node=nodeById(props.run,hoverLoop.value||focusLoop.value||props.selected)
 if(!node?.loop)return null
 const steps=props.run.template.steps
 const start=steps.findIndex(s=>s.nodes[0].id===node.loop.target)
 const end=steps.findIndex(s=>s.nodes[0].id===node.id)
 if(start<0||end<=start)return null
 const ids=steps.slice(start,end+1).flatMap(s=>s.nodes.map(n=>n.id))
 return {targets:new Set(steps[start].nodes.map(n=>n.id)),ids:new Set(ids),label:'返回'+loopDestination(props.run.template,node)+' · '+ids.length+' 个节点 · '+loopModes[node.loop.mode]}
})
const state=n=>props.run.nodes[n?.id]
const finish=n=>['done','skipped'].includes(state(n)?.status)
const running=n=>graphRunning(props.run,n,props.stale)
const edgeTone=edge=>graphEdgeTone(props.run,edge,props.stale)
function hint(node) {
 const s=state(node)
 if(node.kind==='human'&&(s.approval?.via==='ai'||s.decision?.kind==='approval'))return 'AI 代批'
 if(node.loop)return loopProgressLabel(s,node)
 if(node.repairOnly)return '未通过时修复'
 const systems=s.receipt?.git||s.execution?.git
 if(systems?.length>1)return systems.length+' 个系统'
 if(s.receipt?.branch||s.execution?.branch)return s.receipt?.branch||s.execution?.branch
 if(node.systemId)return node.systemId
 if(node.window)return node.window
 if(s.phase){
   const stages=node.packProfile?.stages||['design','implement','test']
   return (node.packProfile?.details?.[s.phase]?.label||node.packId||'Pack')+' · '+(stages.indexOf(s.phase)+1)+'/'+stages.length
 }
 return kindOf(node)
}
function subtitle(node){
 if(node.loop)return '未通过回到'+loopDestination(props.run.template,node)+' · '+loopModes[node.loop.mode]+' · 最多 '+(state(node).limit||node.loop.limit)+' 轮'
 return [node.name,state(node)?.reason,node.systemId,node.window,hint(node)].filter(Boolean).join(' · ')
}
function position(box){
 return {left:box.x+'px',top:box.y+'px',width:box.w+'px',height:box.h+'px'}
}
function reveal(id){
 const el=Array.from(sheet.value?.querySelectorAll('[data-node-card]')||[]).find(el=>el.dataset.nodeCard===id)
 if(!el)return
 const b=el.getBoundingClientRect(),viewport=holder.value.getBoundingClientRect()
 if(b.left<viewport.left||b.right>viewport.right)holder.value.scrollLeft+=(b.left+b.right-viewport.left-viewport.right)/2
 if(b.top<viewport.top||b.bottom>viewport.bottom)holder.value.scrollTop+=(b.top+b.bottom-viewport.top-viewport.bottom)/2
}
function magnify(delta){
 zoom.value=delta?Math.max(.6,Math.min(1.6,Math.round((scale.value+delta)*10)/10)):null
 nextTick(()=>reveal(props.selected||active.value?.id))
}
let observer
onMounted(()=>{
 observer=new ResizeObserver(([entry])=>{
  lw.value=Math.max(260,entry.contentRect.width-4)
  lh.value=Math.max(280,entry.contentRect.height-4)
 })
 observer.observe(holder.value)
})
watch([()=>props.selected,drawing],()=>nextTick(()=>reveal(props.selected)),{flush:'post'})
onBeforeUnmount(()=>observer?.disconnect())
</script>
<template>
 <section class="workflow-graph wf-card" data-workflow-graph aria-label="流程画布">
   <div ref="holder" class="holder">
    <div class="artboard" :style="{width:drawing.width*scale+'px',height:drawing.height*scale+'px'}">
     <div ref="sheet" class="sheet" :class="{dense:drawing.dense}" :style="{width:drawing.width+'px',height:drawing.height+'px',transform:'scale('+scale+')'}">
      <div v-for="band in drawing.bands" :key="band.nodes[0].id" :style="position(band)" class="band" :class="[band.mode,{'returning':scope?.targets.has(band.nodes[0].id)}]">
       <span v-if="band.mode==='parallel'">并行 · {{band.nodes.filter(finish).length}} / {{band.nodes.length}}{{drawing.dense?'':' 已完成'}}</span>
       <span v-else>验收未通过时返工</span>
       <span v-if="band.check" class="group-return" :title="subtitle(band.check)">
        <RefreshLeft class="wf-icon"/>{{band.check.loop.mode==='all'?'回到整组':'回到并行组'}} · 最多 {{state(band.check).limit||band.check.loop.limit}} 轮
       </span>
      </div>
      <svg class="lines" :width="drawing.width" :height="drawing.height" aria-hidden="true">
       <defs>
        <marker v-for="name in ['','ok','live','back']" :id="markerId+name" :key="name" :class="name" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6 Z"/></marker>
       </defs>
       <path v-for="(edge,i) in drawing.edges" :key="i" :d="edge.d" :data-edge-to="edge.to?.id" :class="[edgeTone(edge),{'in-range':edge.repeat&&scope?.ids.has(edge.from?.id)}]" :marker-end="edge.noArrow?null:'url(#'+markerId+edgeTone(edge)+')'"/>
      </svg>
      <button v-for="c in drawing.cards" :key="c.node.id" type="button" class="node"
       :data-node-card="c.node.id" :data-running="running(c.node)||null" :data-tone="toneOf(state(c.node))"
       :data-in-loop="scope?.ids.has(c.node.id)||null" :data-return-target="scope?.targets.has(c.node.id)||null"
       @mouseenter="hoverLoop=c.node.loop?c.node.id:null" @mouseleave="hoverLoop=null"
       @focus="focusLoop=c.node.loop?c.node.id:null" @blur="focusLoop=null"
       :title="subtitle(c.node)" :aria-pressed="selected===c.node.id" :style="position(c)"
       @click="emit('select',c.node.id)">
       <span class="node-top">
        <NodeIcon :node="c.node"/>
        <b class="wf-cut">{{c.node.name}}</b>
        <small>{{String(order.get(c.node.id)+1).padStart(2,'0')}}</small>
       </span>
       <span class="node-info">
        <span v-if="running(c.node)" class="run-beacon" aria-hidden="true"></span>
        <FlowStatus :state="state(c.node)" :node="c.node"/>
        <span class="wf-cut" :title="hint(c.node)"><RefreshLeft v-if="c.node.loop" class="wf-icon"/>{{hint(c.node)}}</span>
       </span>
      </button>
     </div>
    </div>
   </div>
   <footer class="wf-row between">
    <button v-if="active" type="button" class="wf-btn small link" @click="emit('select',active.id)"><Aim/>定位当前节点</button>
    <small v-else>选择节点查看详情</small>
    <small v-if="scope" class="scope wf-cut" :title="scope.label">{{scope.label}}</small>
    <div class="controls wf-row">
     <button type="button" title="缩小" aria-label="缩小" :disabled="scale<=.6" @click="magnify(-.15)"><ZoomOut class="wf-icon"/></button>
     <button type="button" title="恢复原始尺寸" @click="zoom=1">{{Math.round(scale*100)}}%</button>
     <button type="button" title="放大" aria-label="放大" :disabled="scale>=1.6" @click="magnify(.15)"><ZoomIn class="wf-icon"/></button>
     <button type="button" title="适配画布" aria-label="适配画布" @click="magnify(0)"><FullScreen class="wf-icon"/></button>
    </div>
   </footer>
 </section>
</template>
<style scoped>
.workflow-graph{display:grid;grid-template-rows:minmax(0,1fr) auto;height:100%;min-height:0;overflow:hidden;position:relative}
.holder{position:relative;min-height:0;overflow:auto;display:flex;scrollbar-width:thin;background:radial-gradient(var(--bh-line) .75px,transparent .9px) center/17px 17px,var(--bh-surface)}
.artboard{flex:none;margin:auto;position:relative}
.sheet{position:absolute;left:0;top:0;transform-origin:0 0}
.band,.node,.lines{position:absolute}
.lines{inset:0;pointer-events:none;overflow:visible;--ink:var(--wf-bd)}
.lines>path{stroke:var(--ink);stroke-width:1.65;fill:none}
.lines marker path{fill:var(--ink)}
.lines .ok{--ink:color-mix(in srgb,var(--bh-success) 68%,var(--bh-line))}
.lines .back{--ink:var(--bh-warning)}
.lines .live{--ink:var(--bh-primary)}
.lines>path.back{stroke-dasharray:4 4}
.lines>path.in-range{stroke-width:2.5}
.node[data-in-loop=true]{background:color-mix(in srgb,var(--wf-warn) 68%,var(--bh-surface));box-shadow:0 0 0 3px color-mix(in srgb,var(--bh-warning) 18%,transparent)}
.node[data-return-target=true]{border:2px dashed var(--bh-warning)}
.scope{color:var(--bh-warning);flex:1;text-align:center}
@media(max-width:650px){.scope{display:none}}
.lines>path.live{stroke-width:2;stroke-dasharray:4 5;animation:wf-flow 1.25s linear 2}
@keyframes wf-flow{to{stroke-dashoffset:-18}}
.band{border:1px dashed var(--wf-bd);background:color-mix(in srgb,var(--wf-sky) 68%,transparent);border-radius:15px}
.band.repair{background:color-mix(in srgb,var(--wf-warn) 67%,transparent);border-color:color-mix(in srgb,var(--bh-warning) 34%,var(--bh-line))}
.band span{position:absolute;top:3px;left:7px;color:var(--wf-accent);font-size:12px;font-weight:600;z-index:1;background:var(--wf-sky);padding:0 4px;border-radius:4px}
.band.repair span,.band .group-return{color:var(--bh-warning);background:var(--wf-warn)}
.band .group-return{left:auto;right:7px;display:flex;align-items:center;gap:3px;line-height:18px}
.band .group-return .wf-icon{width:13px;height:13px}
.band.returning{border-color:var(--bh-warning);background:color-mix(in srgb,var(--wf-warn) 58%,transparent)}
.dense .band .group-return{font-size:11px;right:4px;padding-inline:2px}
.dense .band .group-return .wf-icon{display:none}
.node{
 --stripe:var(--wf-bd);text-align:left;background:var(--bh-surface);padding:10px 12px;border:1px solid var(--wf-bd);border-radius:11px;
 display:flex;flex-direction:column;justify-content:center;gap:8px;box-shadow:0 2px 4px rgba(24,40,79,.035);
 transition:border-color .17s,box-shadow .17s
}
.node[data-tone=green]{--stripe:var(--bh-success)}
.node[data-tone=primary]{--stripe:var(--bh-primary)}
.node[data-tone=amber]{--stripe:var(--bh-warning)}
.node[data-tone=danger]{--stripe:var(--bh-danger)}
.node:not([data-tone=muted]){border-color:color-mix(in srgb,var(--stripe) 60%,var(--bh-line))}
.node[data-running=true]{box-shadow:0 0 0 3px var(--bh-primary-soft)}
.run-beacon{position:absolute;top:6px;right:6px;width:6px;height:6px;border-radius:50%;background:var(--bh-primary);box-shadow:0 0 0 2px var(--bh-primary-soft);animation:wf-beacon 2s ease-out}
@keyframes wf-beacon{0%,55%,100%{opacity:1}30%{opacity:.42}}
.node:hover,.node[aria-pressed=true]{border-color:var(--bh-primary);box-shadow:0 0 0 2px var(--bh-primary-soft),0 5px 12px rgba(28,49,78,.09)}
.node[aria-pressed=true]{outline:1px solid var(--bh-primary)}
.node-top,.node-info{display:flex;width:100%;align-items:center;gap:8px}
.node-top small{font-family:var(--bh-font-mono);margin-left:auto;color:var(--wf-muted);font-size:11px}
.node-top b{font-size:15px}
.node-top .wf-symbol{width:26px;height:26px;border-radius:7px}
.node-info .wf-pill{padding:2px 6px;flex:none}
.node-info .wf-cut{color:var(--wf-muted);font-size:12px}
.node-info .wf-icon{height:12px;width:12px;margin-right:3px}
.dense .node{gap:2px;padding:4px 7px;align-items:center;text-align:center}
.dense .node-top,.dense .node-info{justify-content:center}
.dense .node-top b{font-size:13px}
.dense .node-top .wf-symbol,.dense .node-top small{display:none}
.dense .node-info{flex-direction:column;gap:2px}
.dense .node-info .wf-cut{max-width:100%;font-size:11px}
.dense .node-info .wf-pill{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:1px 5px}
@media(prefers-reduced-motion:reduce){.node{transition:none}.run-beacon,.lines>path.live{animation:none}}
@media(max-height:820px){.node{gap:5px;padding-block:8px}}
footer{padding:6px 11px;background:var(--bh-surface);border-top:1px solid var(--bh-line)}
.controls{gap:2px}
.controls button{color:var(--wf-muted);font-size:12px;min-width:30px;min-height:30px;border:none;border-radius:6px;background:none}
.controls button:hover:not(:disabled){background:var(--wf-sky);color:var(--wf-accent)}
@media(max-width:470px){footer{padding:4px 5px}.controls button{padding-inline:4px}}
</style>
