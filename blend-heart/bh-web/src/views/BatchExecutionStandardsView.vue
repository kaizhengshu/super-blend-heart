<script setup>
import {ref,computed,onMounted} from 'vue'
import {ElMessage} from 'element-plus'
import {getBatchExecutionStandards,putBatchExecutionStandards} from '../api'
const loading=ref(true),saving=ref(false),tab=ref('common'),policy=ref(null)
const drafts=ref({common:'',batch:''}),saved=ref({}),failure=ref('')
const labels={common:'公共规范',batch:'普通定时任务',node:'编排节点'}
const hints={
 common:'适用于普通定时任务和所有模型节点。新流程发起时锁定版本，已锁定的流程沿用原版。',
 batch:'只对普通定时任务生效。保留已有自定义规则，公共条款可移至公共规范。',
 node:'立即执行和定时执行使用同一套规则。执行时间只影响派工，节点通过验收后才能继续。'
}
const dirty=computed(()=>saved.value[tab.value]!==drafts.value[tab.value])
async function load(){
 loading.value=true
 failure.value=''
 try{
   const batch=await getBatchExecutionStandards()
   const shared=await getBatchExecutionStandards(true).catch(e=>{if(e.status!==404)throw e})
   policy.value=shared?.nodePolicy?shared:null
   tab.value=policy.value?'common':'batch'
   drafts.value={batch:batch.content||'',common:policy.value?.content||''}
   saved.value={...drafts.value}
 }catch(e){failure.value=e.message}finally{loading.value=false}
}
async function save(){
 const key=tab.value,content=drafts.value[key]
 saving.value=true
 try{
   const result=await putBatchExecutionStandards(content,key==='common')
   drafts.value[key]=saved.value[key]=result.content??content
   ElMessage.success(labels[key]+'已保存')
 }catch(e){ElMessage.error(e.message)}finally{saving.value=false}
}
onMounted(load)
</script>
<template>
<section v-loading="loading" class="es-page">
 <el-alert v-if="failure" :title="failure" type="error" :closable="false"><el-button @click="load">重新加载</el-button></el-alert>
 <template v-else-if="!loading">
  <el-tabs v-if="policy" v-model="tab">
    <el-tab-pane v-for="(name,key) in labels" :key="key" :name="key" :label="name+(drafts[key]!==saved[key]?' · 未保存':'')"/>
  </el-tabs>
  <el-alert v-else title="当前服务仅支持普通定时任务规范" :closable="false" type="info"/>
  <p class="es-lead">{{hints[tab]}}</p>
  <template v-if="tab!=='node'">
   <el-input v-model="drafts[tab]" :disabled="saving" maxlength="20000" show-word-limit type="textarea" :rows="tab==='common'?6:15"/>
   <div class="es-foot"><span class="es-path">{{tab==='common'?policy.path:'control/batch/execution-standards.md'}}</span>
    <el-button type="primary" :loading="saving" :disabled="!dirty" @click="save">保存{{labels[tab]}}</el-button>
   </div>
  </template>
  <pre v-else>{{policy.nodePolicy}}</pre>
  <details v-if="policy" :open="tab==='common'"><summary>共用运行纪律 · 系统自动追加</summary><pre>{{policy.discipline}}</pre></details>
  <p v-if="policy" class="es-lead">普通任务使用 batch_completion 记录完成情况和限制。编排节点使用 BH_RESULT 关联本轮产物、交接字段和验收结果。</p>
 </template>
</section>
</template>
<style scoped>
pre{white-space:pre-wrap;line-height:1.8;font:inherit;background:var(--bh-paper);padding:14px;border-radius:8px}
details{margin-top:18px;cursor:pointer}

.es-page {
  max-width: 920px;
}
.es-lead {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  margin: 4px 0 12px;
}
.es-foot {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-top: 12px;
}
.es-path {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
