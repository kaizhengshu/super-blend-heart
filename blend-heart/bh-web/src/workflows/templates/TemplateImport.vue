<script setup>
import {ref,shallowRef} from 'vue'
import {ElMessage} from 'element-plus'
import {request} from '../client.js'
import FlowDialog from '../shared/FlowDialog.vue'
import PlanSteps from './PlanSteps.vue'
import {decode,maxBytes} from './transfer.js'
import {checkedDraft,draftProblem} from '../designer/examination.js'
const props=defineProps({catalog:Object})
const emit=defineEmits(['saved'])
const file=ref(),busy=ref(false),preview=shallowRef(null)
async function choose(event){
 const input=event.target, source=input.files[0]
 input.value=''
 if(!source||busy.value)return
 busy.value=true
 try{
   if(source.size>maxBytes)throw Error('请选择不超过 8 MB 的模板。')
   const draft=decode(await source.text(),props.catalog)
   const report=await request('/templates/validate',{template:draft})
   const issue=draftProblem(report.template,props.catalog)
   if(issue)throw Error(issue.message)
   if(!checkedDraft(report).passed)throw Error('模板校验未通过。')
   preview.value={draft,report}
 }catch(e){ElMessage.error(e.message)}
 finally{busy.value=false}
}
async function save(){
 if(busy.value||!preview.value)return
 busy.value=true
 try{
  const {draft,report}=preview.value
  const result=await request('/templates',{template:draft,trialToken:report.trialToken})
  preview.value=null
  emit('saved',result.template)
  ElMessage.success('已新增个人模板')
 }catch(e){ElMessage.error(e.message)}
 finally{busy.value=false}
}
</script>
<template>
 <input hidden type="file" accept=".json,application/json" ref="file" @change="choose"/>
 <button type="button" class="wf-btn" :disabled="busy" @click="file.click()">导入模板</button>
 <FlowDialog v-if="preview" title="导入预览" :busy="busy" @close="preview=null">
  <div class="wf-stack">
   <h3>{{preview.report.template.name}}</h3>
   <p v-if="preview.draft.description">{{preview.draft.description}}</p>
   <p class="wf-note">仅新增个人模板，不会执行。公共节点使用本机版本，请核对指令、写入范围和审批设置。</p>
   <PlanSteps :template="preview.report.template"/>
  </div>
  <template #footer>
   <button type="button" class="wf-btn" :disabled="busy" @click="preview=null">取消</button>
   <button type="button" class="wf-btn primary" :disabled="busy" @click="save">导入为个人模板</button>
  </template>
 </FlowDialog>
</template>
