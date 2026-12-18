<script setup>
import SessionIdentity from './SessionIdentity.vue'
import {computed} from 'vue'
import WorkspaceEvidence from './WorkspaceEvidence.vue'
import {Timer} from '@element-plus/icons-vue'
import {dateOf,loopModes,loopTargets,phases,topicPath,batchPath,loopProgressLabel} from '../present.js'
import {decisionName} from './commands.js'
import {workspaceWait} from './workspaceWait.js'
import NodeFiles from './NodeFiles.vue'
import Materials from '../shared/Materials.vue'

const props=defineProps({run:{type:Object,required:true},node:{type:Object,required:true},state:{type:Object,required:true},actions:{type:Array,required:true},busy:Boolean})
defineEmits(['action','output','select','inspect'])
const targets=computed(()=>loopTargets(props.run.template,props.node))
const schedule=computed(()=>props.run.schedules?.find(entry=>entry.nodeId===props.node.id))
const stageIds=computed(()=>props.node.packProfile?.stages||Object.keys(phases))
const human=computed(()=>props.node.kind==='human')
const confirmed=computed(()=>props.state.approval||props.state.keepApproval)
const check=computed(()=>props.node.aiApproval&&!props.run.inputs.manualApprovals?.includes(props.node.id))
const more=computed(()=>props.node.ref||props.node.requires?.length||props.node.agreements?.length||props.node.scriptId||props.node.packId||props.node.autonomous||props.node.manual||check.value||props.node.peerReview)
</script>
<template>
 <div class="wf-stack task">
  <div v-if="state.reason||state.decision" class="wf-note" :class="{warn:!state.decision&&['waiting','blocked','review','unverified'].includes(state.status),bad:state.status==='failed',info:!!state.decision}">
    <p class="wf-prose">{{state.reason||'正在等待另一位 AI 核对当前依据。'}}</p>
    <small v-if="state.decision">依据不足时转人工处理。</small>
  </div>
  <section v-if="state.phase">
   <div class="wf-row phases">
    <span v-for="id in stageIds" :key="id" :class="{current:state.phase===id,done:state.status==='done'||state.history?.some(a=>a.phase===id&&state.phaseSources?.includes(a.attempt))}">{{node.packProfile?.details?.[id]?.label || phases[id]}}</span>
   </div>
   <p v-if="node.packProfile?.details?.[state.phase]?.checklist?.length">本阶段必备章节 · {{node.packProfile.details[state.phase].checklist.join('、')}}</p>
   <small>阶段 {{stageIds.indexOf(state.phase)+1}} / {{stageIds.length}} · 共用本次开题和会话{{node.designGate?'，设计完成后先确认':''}}</small>
  </section>
  <small v-if="!human && state.receipt?.completed && !node.peerReview && !node.minCases && !node.documentRule && !node.manual && !node.loop">执行已结束 · 未开启业务验收</small>
  <section v-if="state.receipt?.summary&&state.receipt.summary!==state.reason">
   <h4>{{state.review==='question'?'需要你的决定':'执行结论'}}</h4><p class="wf-prose">{{state.receipt.summary}}</p>
  </section>
  <section v-if="state.note&&state.note!==state.reason"><h4>本次处理意见</h4><p class="wf-prose">{{state.note}}</p></section>
  <SessionIdentity v-if="state.execution?.sessionId" :run-id="run.id" :node-id="node.id" :execution="state.execution"/>
  <WorkspaceEvidence v-if="!human" :attempt="state" :node="node" :system-ids="run.inputs.systemIds"/>
  <section v-if="state.execution?.topicId||state.execution?.runId" class="wf-row">
    <router-link v-if="state.execution?.topicId" :to="topicPath(state.execution.topicId)">查看开题 ↗</router-link>
    <router-link v-if="state.execution?.runId" :to="batchPath(state.execution.runId)">查看执行记录 ↗</router-link>
  </section>
  <section v-if="node.loop" class="wf-note">
   <h4>{{loopProgressLabel(state,node)}}</h4>
   <p>未通过时返回{{targets.length>1?'并行组':''}}
    <button v-for="target in targets" :key="target.id" type="button" class="wf-btn small link" @click="$emit('select',target.id)">{{target.name}} ↗</button>
   </p>
   <p v-if="node.loop.judge==='program'">程序判断 · 至少 {{node.loop.minimum}} 个不同用例</p>
   <p v-else-if="node.loop.judge">{{node.loop.judge==='ai'?'AI':'人工'}}判断 · {{node.loop.condition}}</p>
   <small>{{loopModes[node.loop.mode]}}，最多轮次包含首次验收。</small>
  </section>
  <section v-if="node.prompt"><h4>{{human?'确认事项':node.kind==='script'?'执行说明':'节点指令'}}</h4><p class="wf-prose prompt">{{node.prompt}}</p></section>
  <p v-if="state.receipt?.omitted?.length" class="wf-note warn">有 {{state.receipt.omitted.length}} 份文件未进入文本快照，请在原题查看。</p>
  <section v-if="node.documentRule">
   <h4>程序验收 · {{ ({sections:'必备章节 '+(node.sections||[]).join('、'),json:'有效 JSON',markdown:'Markdown 标题与清单',noDifferences:'差异清单为空'})[node.documentRule] }}</h4>
   <p>{{ state.receipt?.program?.reason || "等待交付" }}</p>
  </section>
  <section v-if="node.minCases">
   <h4>程序验收 · 不同用例编号至少 {{node.minCases}} 个</h4>
   <p v-if="state.receipt?.program" class="wf-note" :class="{warn:state.receipt.program.status!=='passed'}">
    执行成功 · {{state.receipt.program.status==='passed'?'程序验收通过':'程序验收未通过'}} · {{state.receipt.program.reason}}
   </p>
   <small v-else>验收通过后继续已开启的复核和确认。</small>
  </section>
  <section v-if="node.acceptance"><h4>{{human?'确认标准':'验收条件'}}</h4><p class="wf-prose">{{node.acceptance}}</p></section>
  <section v-if="node.checklist?.length"><h4>核对清单</h4><ul><li v-for="(item,i) in node.checklist" :key="i">{{item}}</li></ul></section>
  <NodeFiles v-if="human" :run="run" :node="node" upstream compact @output="$emit('output',$event)"/>
  <NodeFiles v-else :run="run" :node="node" compact @output="$emit('output',$event)"/>
  <section v-if="confirmed" class="wf-note">
    <b>{{confirmed.outcome==='approve'?'已确认':'已退回'}} · {{decisionName(confirmed)}}</b>
    <p v-if="confirmed.note" class="wf-prose">{{confirmed.note}}</p>
    <small>{{dateOf(confirmed.at)}}</small>
    <Materials v-if="confirmed.minutes" :model-value="[confirmed.minutes]" readonly/>
  </section>
  <section v-if="state.reuse" class="wf-note good">
    <b>{{state.reuse.by==='human'?'人工确认沿用':'AI 判断沿用'}}</b><p>{{state.reuse.note}}</p>
  </section>
  <section v-if="node.window||schedule||actions.includes('change')&&!human">
   <div class="wf-row">
    <Timer class="wf-icon"/><span>{{node.window||'不限启动时段'}}</span><small v-if="node.window">北京</small>
    <button v-if="actions.includes('change')&&schedule?.status!=='conflict'" class="wf-btn small link wf-right" type="button" :disabled="busy" @click="$emit('action','reschedule')">修改时段</button>
   </div>
   <small v-if="state.dueAt">下一次可启动 · {{dateOf(state.dueAt)}}</small>
   <div v-if="schedule?.status==='conflict'||schedule?.status==='pending'" class="wf-note warn">
    <p>{{schedule.error||(schedule.status==='conflict'?'定时侧和流程侧的时段不同。':'定时任务待同步。')}}</p>
    <button v-if="workspaceWait(state)!=='unknown'" type="button" class="wf-btn small" :disabled="busy" @click="$emit('action',schedule.status==='conflict'?'sync':'tick')">{{schedule.status==='conflict'?'核对两处时段':'重试同步'}}</button>
   </div>
  </section>
  <details v-if="more" class="wf-fold">
    <summary>执行与确认规则</summary>
    <div class="wf-stack rules">
      <p v-if="node.ref">公共节点 · {{node.ref}} · v{{node.version}}</p>
      <p v-if="node.packId">Pack · {{node.packId}}</p>
      <p v-if="node.scriptId">脚本 · {{node.scriptId}}</p>
      <p v-if="node.requires?.length">环境要求 · {{node.requires.join('、')}}</p>
      <p v-if="node.agreements?.length">汇合时核对 · {{node.agreements.join('、')}}</p>
      <p v-if="node.autonomous">自主执行，重要决策依据不足时转人工。</p>
      <p v-if="node.peerReview">由另一位 AI 复核结果。</p>
      <p v-if="human||node.manual">{{check?'AI 代批，依据不足转人工。':'发起人在本机确认。'}}</p>
    </div>
  </details>
 </div>
</template>
<style scoped>
.task{font-size:13px;gap:15px}
.task h4{margin-bottom:5px}
.task ul{margin:4px 0;padding-left:20px}
.rules{gap:7px}
.prompt{max-height:235px;overflow:auto}
.phases{gap:4px;margin-bottom:5px}
.phases span{flex:1;text-align:center;border-radius:6px;padding:6px 3px;color:var(--wf-muted);background:var(--bh-surface-raised);font-size:12px}
.phases span.current{color:var(--wf-accent);font-weight:600;background:var(--bh-primary-soft)}
.phases span.done{color:var(--bh-success);background:var(--wf-good)}
</style>
