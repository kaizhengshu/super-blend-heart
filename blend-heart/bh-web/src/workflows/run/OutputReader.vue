<script setup>
import {computed,ref,watch} from 'vue'
import {Refresh} from '@element-plus/icons-vue'
import {useArtifactBody} from '../shared/useArtifactBody.js'
import {dateOf,fileSize,topicPath,batchPath,phases} from '../present.js'
import {groups} from '../shared/artifacts.js'
import RevealFile from '../shared/RevealFile.vue'
import {useReadingPosition} from '../shared/useReadingPosition.js'
import LoadNotice from '../shared/LoadNotice.vue'
import DocumentCanvas from '../../components/documents/DocumentCanvas.vue'
import DocumentOpenLink from '../shared/DocumentOpenLink.vue'
import RunEvents from './RunEvents.vue'
import WorkspaceEvidence from './WorkspaceEvidence.vue'

const props=defineProps({item:{type:Object,required:true},versions:{type:Array,required:true}})
defineEmits(['select','file'])
const holder=ref(),tab=ref('text')
const tabs={text:'正文',review:'验收与复核',source:'来源与历史'}
const {run,file,key}=props.item
const {document,loading,error,refresh}=useArtifactBody(()=>props.item)

const origin=computed(()=>props.item.attempt.execution||{})
const receipt=computed(()=>props.item.attempt.receipt)
const restore=useReadingPosition(holder,()=>run.id+':read:'+key+':'+tab.value)
watch(document,(data,previous)=>{if(data&&!previous&&tab.value==='text')restore()})
</script>
<template>
 <article class="file">
  <header class="wf-stack">
   <div class="wf-row">
    <slot name="before-title"/>
    <h2 class="wf-flex wf-cut" :title="item.name">{{item.name}}</h2>
    <span class="wf-pill" :data-tone="groups[item.group].tone">{{item.label}}</span>
    <DocumentOpenLink :item="item"/>
    <button v-if="file" type="button" class="wf-btn icon small" :disabled="loading" title="重新核对正文" aria-label="重新核对正文" @click="refresh"><Refresh/></button>
    <RevealFile v-if="document&&file" :id="run.id" :digest="file.digest" :selection="key" :verify="refresh" :disabled="loading"/>
   </div>
   <div class="wf-row meta">
    <button type="button" class="wf-btn small link" @click="$emit('select',item.node.id)">{{item.node.name}} ↗</button>
    <small v-if="item.attempt.phase">{{phases[item.attempt.phase]}}</small>
    <small v-if="item.attempt.attempt">第 {{item.attempt.attempt}} 次执行</small>
    <small v-if="file">{{fileSize(file.byteSize??file.size)}}</small>
   </div>
   <div class="wf-tabs" role="group" aria-label="阅读视图">
     <button v-for="(name,id) in tabs" :key="id" type="button" :aria-pressed="tab===id" @click="tab=id">{{name}}</button>

   </div>
  </header>
  <div ref="holder" class="content">
   <div v-if="item.missing" class="wf-note warn notice">正文缺失或与记录不符，恢复原文件后请重新读取。</div>
   <div v-else-if="item.historical" class="wf-note warn notice">历史产物，仅供追溯。</div>
   <div v-else-if="item.group==='unverified'" class="wf-note warn notice">{{item.run.evidenceIssue?.nodeId===item.node.id?item.run.evidenceIssue.message:'尚待核实。请在节点中确认沿用或补跑。'}}</div>
   <template v-if="tab==='text'">
    <section v-if="!file" class="output-empty">
     <span class="wf-pill" :data-tone="item.attempt.receipt?.outcome==='question'?'amber':'muted'">{{item.attempt.receipt?.outcome==='question'?'待补充':'尚未生成'}}</span>
     <h3>{{item.attempt.receipt?.outcome==='question'?'需要补充信息后才能生成产物':'这份产物还未生成'}}</h3>
     <p>预期文件：{{item.name}}。这里现在没有可阅读的正文。</p>
     <button type="button" class="wf-btn small primary" @click="$emit('select',item.node.id)">{{item.attempt.receipt?.outcome==='question'?'去节点补充信息':'查看节点状态'}}</button>
     <details v-if="item.state.reason||item.attempt.receipt?.summary" class="wf-fold">
      <summary>查看原始执行说明</summary>
      <p class="wf-prose">{{item.attempt.receipt?.summary||item.state.reason}}</p>
     </details>
    </section>
    <LoadNotice v-else-if="!document" :loading="loading" :error="error" @retry="refresh"/>
    <DocumentCanvas v-else :name="file.relativePath||file.name||item.name" :content="document.content" :binary="!!file.byteDigest"/>
   </template>
   <div v-else-if="tab==='review'" class="wf-stack">
    <div><h3>验收条件</h3><p class="wf-prose">{{item.node.acceptance||'未设置额外条件'}}</p></div>
    <div v-if="receipt"><h3>执行结论</h3><p class="wf-prose">{{receipt.summary}}</p></div>
    <div v-if="item.state.reuse&&!item.historical" class="wf-note">
     {{item.state.reuse.by==='human'?'人工确认沿用':'AI 判断沿用'}} · {{dateOf(item.state.reuse.at)}}
     <p>{{item.state.reuse.note}}</p>
    </div>
    <h3>节点记录</h3>
    <RunEvents :run="item.run" :node-id="item.node.id"/>
   </div>
   <section v-else class="wf-stack">
    <h3>来源</h3>
    <p>{{run.template.name}} · v{{run.template.version}} · {{run.id}}</p>
    <code v-if="file">SHA-256 · {{file.byteDigest||file.digest}}</code>
    <WorkspaceEvidence :attempt="item.attempt" :node="item.node" :system-ids="item.run.inputs.systemIds"/>
    <div v-if="origin.topicId||origin.runId" class="wf-row">
      <router-link v-if="origin.topicId" :to="topicPath(origin.topicId)">查看开题 ↗</router-link>
      <router-link v-if="origin.runId" :to="batchPath(origin.runId)">查看执行记录 ↗</router-link>
    </div>
    <h3>同一节点的其他产物</h3>
    <small v-if="!versions.length">没有其他产物</small>
    <button v-for="v in versions" :key="v.key" type="button" class="wf-row other" @click="$emit('file',v.key)">
     <span class="wf-flex">{{v.name}}</span>
     <small>第 {{v.attempt.attempt}} 次</small><span class="wf-pill" :data-tone="groups[v.group].tone">{{v.label}}</span>
    </button>
   </section>
  </div>
 </article>
</template>
<style scoped>
.file{display:grid;grid-template-rows:auto minmax(0,1fr);height:100%;min-height:0}
header.wf-stack{gap:0;padding:8px 14px 0;min-width:0}
header .meta{margin-left:-7px}
header .wf-tabs{margin-top:5px}
header .wf-check{white-space:nowrap}
.content{overflow:auto;overscroll-behavior:contain;padding:10px 14px 24px;scrollbar-gutter:stable}
.content{background:var(--bh-paper)}
.output-empty{width:min(100%,720px);margin:16px auto;padding:20px;border:1px solid var(--bh-line);border-radius:12px;background:var(--bh-surface);display:grid;gap:10px;justify-items:start}
.output-empty h3{font-size:19px}.output-empty p{color:var(--wf-muted)}
.content .wf-stack>div:not(.wf-note){background:var(--bh-card);padding:16px;border:1px solid var(--bh-line);border-radius:10px}
.content h3{margin-bottom:5px}
.notice{margin-bottom:15px}
.other{border:1px solid var(--bh-line);border-radius:var(--bh-radius-sm);padding:8px;text-align:left;background:var(--bh-surface)}
.other:hover{background:var(--wf-sky)}
.content pre{font-size:13px}
@container(max-width:680px){header.wf-stack{padding:7px 13px 0}.content{padding:14px}.wf-tabs{gap:12px}}
</style>
