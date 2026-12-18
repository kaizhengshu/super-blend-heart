<script setup>
import NodeIcon from '../shared/NodeIcon.vue'
import {kindOf, loopModes, loopDestination} from '../present.js'
defineProps({expanded:Boolean,template:{type:Object,required:true},manual:{type:Array,default:()=>[]}})
</script>
<template>
 <div class="wf-stack steps">
  <section v-for="(step,i) in template.steps" :key="i" :class="{parallel:step.nodes.length>1}">
   <small v-if="step.nodes.length>1">并行执行 · 等待全部完成</small>
   <details :open="expanded" v-for="node in step.nodes" :key="node.id" class="node">
    <summary>
     <NodeIcon :node="node"/>
     <span class="wf-flex">
      <b>{{node.name}}</b>
      <small>{{kindOf(node)}}<template v-if="node.systemId"> · {{node.systemId}}</template><template v-if="node.window"> · {{node.window}}</template><template v-if="node.aiApproval&&!manual.includes(node.id)"> · AI 代批</template><template v-else-if="node.manual||node.designGate"> · 人工确认</template><template v-if="node.peerReview"> · AI 复核</template><template v-if="node.autonomous"> · 自主执行</template><template v-if="node.repairOnly"> · 未通过才执行</template></small>
     </span>
    </summary>
    <div class="wf-stack spec">
     <p v-if="node.prompt"><strong>{{node.kind==='human'?'确认事项':'节点指令'}}</strong>{{node.prompt}}</p>
     <p v-if="node.checklist?.length"><strong>核对清单</strong>{{node.checklist.join('、')}}</p>
     <p v-if="node.requires?.length"><strong>前提条件</strong>{{node.requires.join('、')}}</p>
     <p v-if="node.writes"><strong>写入范围</strong>{{node.systemId||'发起时选择的业务仓'}}</p>
     <p v-if="node.sharedFiles?.length">下游交接 · {{ node.sharedFiles.join("、") }}</p>
     <p v-if="node.documentRule">程序验收 · {{ ({sections:'必备章节 '+(node.sections||[]).join('、'),json:'有效 JSON',markdown:'Markdown 标题与清单',noDifferences:'差异清单为空'})[node.documentRule] }}</p>
     <p v-if="node.minCases">程序验收 · 至少 {{node.minCases}} 个不同用例编号</p>
     <p v-if="node.packId||node.scriptId"><strong>{{node.packId?'Pack':'脚本'}}</strong>{{node.packId||node.scriptId}}</p>
     <p v-if="node.systemId"><strong>系统</strong>{{node.systemId}}</p>
     <p v-if="node.expected"><strong>预期产物</strong>{{node.expected}}</p>
     <p v-if="node.acceptance"><strong>验收条件</strong>{{node.acceptance}}</p>
     <p v-if="node.ref"><strong>公共节点</strong>{{node.ref}} · v{{node.version}}</p>
     <p v-if="node.materials?.length"><strong>预设资料</strong>{{node.materials.map(m=>m.name).join('、')}}</p>
    </div>
   </details>
   <small v-for="n in step.nodes.filter(x=>x.loop)" :key="n.id">不通过返回{{loopDestination(template,n)}} · {{loopModes[n.loop.mode]}} · 最多 {{n.loop.limit}} 轮</small>
  </section>
 </div>
</template>
<style scoped>
.steps{gap:6px}
.parallel{border-radius:var(--bh-radius-sm);border:1px dashed var(--wf-bd);background:var(--wf-sky);padding:0 7px 7px}
.steps section>small{display:block;color:var(--wf-accent);padding:6px 3px}
.node{border:1px solid var(--bh-line);background:var(--bh-surface);border-radius:var(--bh-radius-sm)}
.node+.node{margin-top:5px}
.node summary{display:flex;align-items:center;gap:9px;padding:9px 11px;font-size:13px;list-style:none}
.node summary::-webkit-details-marker{display:none}
.node summary small{display:block;margin-top:2px}
.node summary::after{content:'';width:6px;height:6px;border:solid var(--wf-muted);border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin-right:3px}
.node[open] summary::after{transform:rotate(-135deg)}
.spec{padding:0 12px 13px;gap:7px}
.spec p{font-size:13px;color:var(--wf-muted);white-space:pre-wrap}
.spec strong{display:block;color:var(--bh-ink)}
</style>
