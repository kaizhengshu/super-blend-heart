<script setup>
import {computed,onBeforeUnmount,ref,useId,watch} from 'vue'
import {Document} from '@element-plus/icons-vue'
import {workflowApi,messageOf} from '../client.js'
import DocumentOpenLink from '../shared/DocumentOpenLink.vue'
import {reviewEvidence,createReviewArtifactReader} from './reviewEvidence.js'

const props=defineProps({run:{type:Object,required:true},node:{type:Object,required:true},busy:Boolean})
const panelId=useId()
const evidence=computed(()=>reviewEvidence(props.run,props.node))
const body=ref(null)
const reader=createReviewArtifactReader(workflowApi.artifact,value=>{body.value=value})
const showBody=row=>!!row.item?.file&&!row.item.missing&&!row.item.file.byteDigest
const previewLimit=12000
function toggle(row){
 if(body.value?.key===row.key&&!body.value.error){reader.cancel();body.value=null}
 else reader.open(row,props.run.id)
}
watch(()=>[props.run.id,props.run.revision,props.node.id],()=>{reader.cancel();body.value=null})
onBeforeUnmount(reader.cancel)
</script>

<template>
 <section v-if="evidence" class="wf-stack review-evidence" :aria-labelledby="panelId">
  <div class="wf-row heading">
   <Document class="wf-icon"/>
   <h4 :id="panelId">本次核对依据</h4>
  </div>
  <div class="wf-row meta">
   <span v-if="evidence.round">第 {{evidence.round}} 轮</span>
   <span v-if="evidence.attempt">第 {{evidence.attempt}} 次执行</span>
   <span v-if="evidence.phase">{{evidence.phase}}</span>
   <span>修订 {{run.revision}}</span>
  </div>
  <p v-if="evidence.waiting&&!evidence.hasReport" class="wf-note warn">
   本轮没有可读取的日志报告。下方如有上游文件，只作为交接依据，不代表本轮日志已核实。请先核对本次请求，再填写复查说明。
  </p>
  <p v-else-if="!evidence.records.length" class="wf-note">
   当前没有可定位的文件依据。可核对本页的确认事项和执行结论；这里不会自动采用历史文档。
  </p>
  <article v-for="row in evidence.records" :key="row.key" class="record">
   <div class="wf-row item">
    <div class="wf-flex provenance">
     <b>{{row.name}}</b>
     <small>{{row.scope}} · {{row.producer}}<template v-if="row.attempt"> · 第 {{row.attempt}} 次</template><template v-if="row.phase"> · {{row.phase}}</template><template v-if="row.slot"> · {{row.slot}}</template></small>
     <small v-if="!row.item||row.item.missing" class="warning">此版本暂不可读取，不会替换为其他尝试的文件。</small>
    </div>
    <button v-if="showBody(row)" type="button" class="wf-btn small link" :disabled="busy"
     :aria-expanded="body?.key===row.key" :aria-label="(body?.key===row.key?'收起 ':'查看正文 ')+row.name" @click="toggle(row)">{{body?.key===row.key?'收起':'查看正文'}}</button>
    <DocumentOpenLink v-if="row.item&&!row.item.missing" :item="row.item" compact/>
   </div>
   <div v-if="body?.key===row.key" class="read">
    <p v-if="body.loading" role="status">正在读取选中的版本…</p>
    <div v-else-if="body.error" role="alert" class="wf-note bad">
     {{messageOf(body.error)}}<button type="button" class="wf-btn small link" :disabled="busy" @click="toggle(row)">重试读取</button>
    </div>
    <template v-else>
     <pre tabindex="0" :aria-label="row.name+' 正文'">{{body.content.slice(0,previewLimit)}}</pre>
     <small v-if="body.content.length>previewLimit">此处只显示前 {{previewLimit}} 字符，可用全屏入口阅读全文。</small>
    </template>
   </div>
  </article>
 </section>
</template>

<style scoped>
.review-evidence{border:1px solid var(--bh-line);border-radius:var(--bh-radius-sm);padding:10px 12px;gap:8px;min-width:0}
.heading h4{margin:0}.heading svg{color:var(--wf-accent)}
.meta{gap:6px;flex-wrap:wrap}
.meta span{font-size:12px;background:var(--bh-surface-raised);padding:2px 6px;border-radius:4px}
.record{border-top:1px solid var(--bh-line)}
.item{align-items:flex-start;gap:4px;padding:7px 0;flex-wrap:wrap}
.provenance{overflow-wrap:anywhere;min-width:min(170px,100%)}
.provenance small{display:block;color:var(--wf-muted)}
.provenance .warning{color:var(--bh-danger)}
.read pre{margin:3px 0 6px;padding:9px;background:var(--bh-surface-raised);border-radius:5px;max-height:220px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;line-height:1.5}
</style>
