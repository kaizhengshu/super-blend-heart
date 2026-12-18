<script setup>
import {computed} from 'vue'
const props=defineProps({template:{type:Object,required:true}})
const diagram=computed(()=>{
 const steps=props.template.steps
 const dx=Math.min(50,292/Math.max(1,steps.length-1))
 const width=dx*(steps.length-1)
 const dots=[],lines=[],loops=[]
 let before
 steps.forEach((step,i)=>{
  const gap=Math.min(24,60/Math.max(1,step.nodes.length-1))
  const current=step.nodes.map((node,j)=>({
    x:160-width/2+i*dx,y:42+(j-(step.nodes.length-1)/2)*gap,node,
  }))
  if(before){
   const mid=current[0].x-dx/2
   before.forEach(b=>lines.push('M'+b.x+' '+b.y+' H'+mid+' V42'))
   current.forEach(a=>lines.push('M'+mid+' 42 V'+a.y+' H'+a.x))
  }
  current.forEach(a=>{
   const target=dots.find(b=>b.node.id===a.node.loop?.target)
   if(target)loops.push('M'+a.x+' '+a.y+' V89 H'+target.x+' V'+target.y)
  })
  dots.push(...current)
  before=current
 })
 return {dots,lines,loops}
})
</script>
<template>
<svg viewBox="0 0 320 98" aria-hidden="true" class="wf-mini">
 <path v-for="(d,i) in diagram.lines" :key="'line'+i" :d="d" class="connector"/>
 <path v-for="(d,i) in diagram.loops" :key="'loop'+i" :d="d" class="return"/>
 <g v-for="{node,x,y} in diagram.dots" :key="node.id" :transform="'translate('+x+' '+y+')'" :data-kind="node.kind">
  <rect x="-7" y="-7" width="14" height="14" :rx="node.kind==='human'?3:4" :transform="node.kind==='human'?'rotate(45)':null"/>
  <circle r="2.4"/>
 </g>
</svg>
</template>
<style scoped>
.wf-mini{display:block;width:100%;height:100%;max-width:404px;overflow:visible;color:var(--wf-brand)}
path{fill:none;stroke:currentColor;stroke-width:1.4;opacity:.5}
.return{stroke-dasharray:3 3;opacity:1}
rect{fill:var(--bh-surface);stroke:currentColor;stroke-width:1.35}
circle{fill:currentColor}
g[data-kind=human]{color:var(--bh-warning)}
g[data-kind=pack]{color:var(--bh-success)}
@media (prefers-reduced-motion:no-preference){
 .wf-mini:hover .connector,:global(.template-card:focus-within) .connector{stroke-dasharray:6 6;animation:lib-flow 1s linear infinite;opacity:1}
 .wf-mini:hover .return{animation:lib-flow 1.6s linear infinite}
}
@keyframes lib-flow{to{stroke-dashoffset:-24}}
</style>
