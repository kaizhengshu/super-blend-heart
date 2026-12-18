<script setup>
import {ref,watch} from 'vue'
import {Refresh} from '@element-plus/icons-vue'
import {groups,outputIdentity} from '../shared/artifacts.js'
import {useArtifactBody} from '../shared/useArtifactBody.js'
import {useReadingPosition} from '../shared/useReadingPosition.js'
import {detailPath,dateOf} from '../present.js'
import LoadNotice from '../shared/LoadNotice.vue'
import MarkdownBody from '../../components/MarkdownBody.vue'

const props=defineProps({item:{type:Object,required:true},number:{type:Number,required:true}})
const holder=ref()
const {document,md,loading,error,refresh}=useArtifactBody(()=>props.item)
const restore=useReadingPosition(holder,()=>outputIdentity(props.item)+':compare')
watch(document,(body,previous)=>{if(body&&!previous)restore()})
</script>
<template>
 <article :data-comparing="item.run.id">
  <header>
   <div class="wf-row">
    <h3 class="wf-flex wf-cut" :title="item.name">{{number}} · {{item.name}}</h3>
    <span class="wf-pill" :data-tone="groups[item.group].tone">{{item.label}}</span>
    <button type="button" class="wf-btn icon small" aria-label="重新核对正文" :disabled="loading" @click="refresh"><Refresh/></button>
   </div>
   <small class="wf-cut">{{item.node.name}} · 第 {{item.attempt.attempt}} 次 · {{item.run.template.name}} v{{item.run.template.version}}</small>
   <div class="wf-row">
    <small class="wf-flex wf-cut" :title="item.run.id">{{dateOf(item.run.createdAt)}} · {{item.run.id.slice(-8)}}</small>
    <router-link :to="{path:detailPath(item.run.id),query:{tab:'outputs',file:item.key}}" target="_blank" rel="noopener" title="在新标签页打开所属实例">查看原件 ↗</router-link>
   </div>
  </header>
  <div ref="holder" class="reader">
   <div v-if="item.missing&&!error&&!loading" class="wf-note warn">正文缺失或与记录不符，请重新核对正文。</div>
   <LoadNotice v-else-if="!document" :loading="loading" :error="error" @retry="refresh"/>
   <MarkdownBody v-else-if="md" :text="document.content"/>
   <pre v-else class="wf-prose">{{document.content}}</pre>
  </div>
 </article>
</template>
<style scoped>
article{display:grid;grid-template-rows:auto minmax(0,1fr);min-height:0;min-width:0;border-top:1px solid var(--bh-line)}
header{min-width:0;padding:13px 19px;border-bottom:1px solid var(--bh-line);font-size:12px}
header>small{display:block;margin-block:3px}
.reader{min-height:0;min-width:0;overflow:auto;padding:18px 19px;overscroll-behavior:contain;scrollbar-width:thin}
.reader .md-body{font-size:15px;line-height:1.8}
@media(max-width:800px){header,.reader{padding:12px 13px}}
</style>
