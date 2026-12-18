<script setup>
import {ref} from 'vue'
import {FolderOpened} from '@element-plus/icons-vue'
import {ElMessage} from 'element-plus'
import {workflowApi} from '../client.js'
const props=defineProps({id:String,digest:String,selection:String,verify:Function})
const busy=ref(false)
async function show(){
 if(busy.value)return
 busy.value=true
 try{
   if(props.verify&&!await props.verify())throw Error('未能核对产物，请刷新后重试')
   await workflowApi.reveal(props.id,props.digest,props.selection)
   ElMessage.success('已请求打开所在文件夹')
 }catch(e){ElMessage.error(e.message||'打开文件夹失败')}
 finally{busy.value=false}
}
</script>
<template><button type="button" class="wf-btn icon small" title="打开所在文件夹" aria-label="打开所在文件夹" :aria-busy="busy" :disabled="busy" @click="show"><FolderOpened/></button></template>
