<script setup>
import {computed,ref,watch} from 'vue'
import {Refresh} from '@element-plus/icons-vue'
import {useArtifactBody} from '../shared/useArtifactBody.js'
import {dateOf,fileSize,topicPath,batchPath,phases} from '../present.js'
import {groups} from '../shared/artifacts.js'
import RevealFile from '../shared/RevealFile.vue'
import {useReadingPosition} from '../shared/useReadingPosition.js'
import LoadNotice from '../shared/LoadNotice.vue'
import MarkdownBody from '../../components/MarkdownBody.vue'
import RunEvents from './RunEvents.vue'
import WorkspaceEvidence from './WorkspaceEvidence.vue'

const props=defineProps({item:{type:Object,required:true},versions:{type:Array,required:true}})
defineEmits(['select','file'])
const holder=ref(),raw=ref(false),tab=ref('text')
const tabs={text:'正文',review:'验收与复核',source:'来源与历史'}
const {run,file,key}=props.item
const {document,md,loading,error,refresh}=useArtifactBody(()=>props.item)

const origin=computed(()=>props.item.attempt.execution||{})
const receipt=computed(()=>props.item.attempt.receipt)
const restore=useReadingPosition(holder,()=>run.id+':read:'+key+':'+tab.value)
watch(document,(data,previous)=>{if(data&&!previous&&tab.value==='text')restore()})
</script>
<template>
 <article class="file">
  <header class="wf-stack">
   <div class="wf-row">
    <h2 class="wf-flex">{{item.name}}</h2>
    <span class="wf-pill" :data-tone="groups[item.group].tone">{{item.label}}</span>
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
     <label v-if="md&&document&&tab==='text'" class="wf-check wf-right"><input v-model="raw" type="checkbox"/>原文</label>
   </div>
  </header>
  <div ref="holder" class="content">
   <div v-if="item.missing" class="wf-note warn notice">正文缺失或与记录不符，恢复原文件后请重新读取。</div>
   <div v-else-if="item.historical" class="wf-note warn notice">历史产物，仅供追溯。</div>
   <div v-else-if="item.group==='unverified'" class="wf-note warn notice">{{item.run.evidenceIssue?.nodeId===item.node.id?item.run.evidenceIssue.message:'尚待核实。请在节点中确认沿用或补跑。'}}</div>
   <template v-if="tab==='text'">
    <div v-if="!file" class="wf-note">尚未收到「{{item.node.expected}}」的有效文件。{{item.state.reason}}</div>
    <LoadNotice v-else-if="!document" :loading="loading" :error="error" @retry="refresh"/>
    <MarkdownBody v-else-if="md&&!raw" :text="document.content"/>
    <pre v-else class="wf-prose">{{document.content}}</pre>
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
header.wf-stack{gap:3px;padding:20px 24px 0;min-width:0}
header .meta{margin-left:-7px}
header .wf-tabs{margin-top:5px}
header .wf-check{white-space:nowrap}
.content{overflow:auto;overscroll-behavior:contain;padding:19px 24px 30px;scrollbar-gutter:stable}
.content{background:var(--bh-paper)}
.content .md-body,.content>pre{line-height:1.9;font-size:15px;max-width:840px;margin:0 auto;background:var(--bh-card);border:1px solid var(--bh-line);padding:clamp(15px,3cqw,36px);border-radius:12px}
.content .md-body :deep(h1){font-size:22px;line-height:1.45;margin:0 0 22px}
.content .md-body :deep(h2){border-top:1px solid var(--bh-line);padding:22px 0 0;margin:28px 0 12px;font-size:18px}
.content .md-body :deep(h3){font-size:16px;margin:21px 0 9px;color:var(--wf-accent)}
.content .md-body :deep(p){margin:10px 0 16px}
.content .md-body :deep(th){background:var(--wf-sky);white-space:nowrap}
.content .md-body :deep(td),.content .md-body :deep(th){padding:9px 12px}
.content .wf-stack>div:not(.wf-note){background:var(--bh-card);padding:16px;border:1px solid var(--bh-line);border-radius:10px}
.content h3{margin-bottom:5px}
.notice{margin-bottom:15px}
.other{border:1px solid var(--bh-line);border-radius:var(--bh-radius-sm);padding:8px;text-align:left;background:var(--bh-surface)}
.other:hover{background:var(--wf-sky)}
.content pre{font-size:13px}
@container(max-width:680px){header.wf-stack{padding:7px 13px 0}.content{padding:14px}.wf-tabs{gap:12px}}
</style>
