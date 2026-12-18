<script setup>
import {computed} from 'vue'
import {ElMessage,ElMessageBox} from 'element-plus'
import {encode} from './transfer.js'
import {Download,Lock,CopyDocument,Edit,Clock,User,Share,Right} from '@element-plus/icons-vue'
import MiniGraph from './MiniGraph.vue'
import {nodesOf,sourceOf} from '../present.js'

const props=defineProps({item:{type:Object,required:true},highlight:Boolean,category:String})
defineEmits(['launch','edit','remove','view'])
const nodes=computed(()=>nodesOf(props.item))
const company=computed(()=>props.item.source==='team')
const approvals=computed(()=>nodes.value.filter(n=>n.manual||n.designGate||n.kind==='human').length)
async function download(){
  try{
    const text=encode(props.item)
    await ElMessageBox.confirm('文件包含节点提示词和系统标识，分享前请检查敏感内容。公共节点只导出引用，不包含执行记录。','导出个人模板',{confirmButtonText:'导出 JSON',cancelButtonText:'取消'})
    const link=document.createElement('a')
    link.download=props.item.name.replace(/[\\/:*?"<>|]/g,'_')+'.bh.json'
    link.href=URL.createObjectURL(new Blob([text],{type:'application/json'}))
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),30000)
  }catch(e){if(e?.message)ElMessage.error(e.message)}
}
</script>
<template>
 <article class="wf-card template-card" :class="{highlight}" :data-template="item.id" :data-source="item.source">
   <div class="mini" :class="{clickable:company}" @click="company && ($emit('view'))"><MiniGraph :template="item"/></div>
   <div class="summary">
     <div class="wf-row between">
      <h2><button v-if="company" type="button" class="title" @click="$emit('view')">{{item.name}}</button><template v-else>{{item.name}}</template></h2>
      <span class="wf-pill" :data-tone="company?'primary':'green'"><Lock v-if="company"/><User v-else/>{{sourceOf(item)}}</span>
     </div>
     <p>{{item.description||'查看步骤、执行条件与验收要求'}}</p>
     <div class="wf-row wf-meta">
      <span>{{category}}</span><span><Share class="wf-icon"/>{{nodes.length}} 个节点</span>
      <span v-if="approvals"><User class="wf-icon"/>{{approvals}} 处确认</span>
      <span v-if="nodes.some(n=>n.window)"><Clock class="wf-icon"/>时间窗</span>
      <span class="wf-right">v{{item.version}}</span>
     </div>
   </div>
   <div class="actions wf-row between">
     <button v-if="company" type="button" class="wf-btn small link" @click="$emit('view')">查看详情</button>
     <button v-if="!company" class="wf-btn icon small" type="button" title="导出模板" :aria-label="'导出模板 '+item.name" @click="download"><Download/></button>
     <button v-if="!company" class="wf-btn link small" type="button" :aria-label="'删除个人模板 '+item.name" @click="$emit('remove')">删除</button>
     <button type="button" class="wf-btn link" @click="$emit('edit')"><CopyDocument v-if="company"/><Edit v-else/>{{company?'复制为个人模板':'编辑模板'}}</button>
     <button type="button" class="wf-btn primary" @click="$emit('launch')">用此模板<Right/></button>
   </div>
 </article>

</template>
<style scoped>
.title{font:inherit;color:inherit;background:none;border:none;padding:0;text-align:left}
.title,.clickable{cursor:pointer}
.title:hover{color:var(--wf-accent)}
.actions{flex-wrap:wrap}
.template-card{display:flex;flex-direction:column;overflow:hidden}
.template-card.highlight{border-color:var(--bh-primary);box-shadow:0 0 0 3px var(--bh-primary-soft)}
.mini{height:122px;padding:11px 13px;background:radial-gradient(color-mix(in srgb,var(--bh-primary) 18%,transparent) 1px,transparent 1px) 0 0 / 15px 15px,var(--wf-sky);display:grid;place-items:center}
.summary{display:flex;flex-direction:column;flex:1;padding:18px}
.summary h2{font-size:17px;flex:1}
.summary p{font-size:13px;color:var(--wf-muted);margin:8px 0 15px;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.summary .wf-meta{margin-top:auto;gap:6px 14px}
.wf-meta span{display:inline-flex;gap:4px;align-items:center}
.wf-meta .wf-icon{width:14px;height:14px}
.actions{border-top:1px solid var(--bh-line);padding:12px 16px}
.actions .link{padding-left:0}
@media(max-width:640px){.mini{height:96px}.summary{padding:14px}.actions{padding:9px 13px}}
@media (prefers-reduced-motion:no-preference){
 .template-card{animation:rise .24s ease-out;transition:box-shadow .18s,border-color .18s}
 .template-card:hover,.template-card:focus-within{border-color:var(--wf-brand);box-shadow:var(--bh-shadow)}
}
@keyframes rise{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
</style>
