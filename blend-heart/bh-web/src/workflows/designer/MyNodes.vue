<script setup>
import {ref,computed} from 'vue'
import {ElMessage,ElMessageBox} from 'element-plus'
import {request} from '../client.js'
import {kindOf} from '../present.js'
import {makeNode} from './editing.js'
import NodeSettings from './NodeSettings.vue'
import FlowDialog from '../shared/FlowDialog.vue'

const props=defineProps({catalog:Object})
const emit=defineEmits(['changed','cancel'])
const draft=ref(null),base=ref(null),busy=ref(false),failure=ref('')
const list=computed(()=>props.catalog.personalNodes||[])
function edit(item,kind){
 base.value=item
 draft.value=item?JSON.parse(JSON.stringify(item)):makeNode(kind)
 delete draft.value.digest
 failure.value=''
}
async function save(){
 busy.value=true
 try{
  await request('/nodes/personal',{node:draft.value,nodeId:base.value?.id,digest:base.value?.digest})
  draft.value=null
  emit('changed')
  ElMessage.success('已保存，可从添加节点中选用')
 }catch(e){failure.value=e.message}finally{busy.value=false}
}
async function remove(item){
 try{
  await ElMessageBox.confirm('删除「'+item.name+'」？原有流程中的副本会保留。','删除个人节点',{confirmButtonText:'删除',cancelButtonText:'取消'})
  await request('/nodes/personal/remove',{nodeId:item.id,digest:item.digest})
  emit('changed')
 }catch(e){if(e?.message)ElMessage.error(e.message)}
}
</script>
<template>
 <section class="wf-stack">
  <header class="wf-head">
   <div><button class="wf-btn link" @click="emit('cancel')">← 模板库</button><h1>我的节点</h1>
   <p>添加到流程时复制一份，之后可独立调整。公共节点则跟随团队发布的版本。</p></div>
   <div class="wf-row"><button class="wf-btn" v-for="k in ['prompt','human','pack','script']" :key="k" @click="edit(null,k)">＋ {{kindOf({kind:k})}}</button></div>
  </header>
  <div v-if="!list.length" class="wf-card wf-blank">可以在这里创建，也可以在流程设计器中选中节点，点击「存为我的节点」。</div>
  <article v-for="n in list" :key="n.id" class="wf-card wf-row" style="padding:16px">
   <div class="wf-flex"><b>{{n.name}}</b><p class="wf-cut">{{kindOf(n)}} · {{n.expected||n.acceptance||n.prompt||'未填写说明'}}</p></div>
   <button class="wf-btn" @click="edit(n)">编辑</button><button class="wf-btn link" @click="remove(n)">删除</button>
  </article>
  <FlowDialog v-if="draft" :busy="busy" :title="base?'编辑个人节点':'新建个人节点'" @close="draft=null">
    <NodeSettings v-model="draft" standalone :catalog="catalog" :steps="[{nodes:[draft]}]" :index="0" @close="draft=null"/>
    <p v-if="failure" class="wf-note bad" role="alert">{{failure}}</p>
    <template #footer><button class="wf-btn" :disabled="busy" @click="draft=null">取消</button><button class="wf-btn primary" :disabled="busy" @click="save">保存节点</button></template>
  </FlowDialog>
 </section>
</template>
