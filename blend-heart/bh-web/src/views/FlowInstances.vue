<script setup>
import {computed,defineAsyncComponent} from 'vue'
import {useRoute} from 'vue-router'
import {Refresh,Plus} from '@element-plus/icons-vue'
import {workflowApi} from '../workflows/client.js'
import {useResource} from '../workflows/shared/useResource.js'
import LoadNotice from '../workflows/shared/LoadNotice.vue'
import RunList from '../workflows/lists/RunList.vue'
import {createRunListReader} from '../workflows/lists/loadRunList.js'
import OutputsList from '../workflows/lists/OutputsList.vue'
import TaskGroups from '../workflows/lists/TaskGroups.vue'
import '../workflows/workflow.css'

const LegacyInstances=defineAsyncComponent(()=>import('../workflows/legacy/Instances.vue'))
const route=useRoute()
const tabs={runs:'运行记录',outputs:'产物中心',jobs:'定时任务',topics:'研发任务',legacy:'旧版实例'}
const current=computed(()=>Object.hasOwn(tabs,route.query.tab)?route.query.tab:'runs')
const switchTo=key=>({path:route.path,query:{...route.query,tab:key==='runs'?undefined:key}})
// Only record and artifact lists opt in. Scheduled jobs and tasks keep
// the rich view, and individual document reads retain their authorization.
const payload=computed(()=>({runs:'list',outputs:'outputs',legacy:'legacy'})[current.value]||'details')
const readList=createRunListReader(workflowApi.runList)
const readOutputs=createRunListReader(workflowApi.outputRuns)
const {value:data,loading,error,refresh}=useResource(signal=>{
 if(payload.value==='legacy')return null
 return (payload.value==='list'?readList:payload.value==='outputs'?readOutputs:workflowApi.runs)(signal)
},{interval:15000,watchKey:payload,enabled:()=>payload.value!=='legacy'})
</script>
<template>
 <section class="wf wf-page">
  <header class="wf-head">
    <h1>编排实例</h1>
    <div class="wf-row">
     <button v-if="current!=='legacy'" type="button" class="wf-btn icon" :disabled="loading" :title="current==='outputs'?'刷新产物':'刷新运行记录'" :aria-label="current==='outputs'?'刷新产物':'刷新运行记录'" @click="refresh"><Refresh/></button>
     <router-link to="/flows/templates" class="wf-btn primary"><Plus/>从模板发起</router-link>
    </div>
  </header>
  <nav class="wf-tabs instance-views" aria-label="编排实例视图">
   <router-link v-for="(name,key) in tabs" :key="key" :aria-current="current===key?'page':null" :to="switchTo(key)">{{name}}</router-link>
  </nav>
  <LegacyInstances v-if="current==='legacy'"/>
  <LoadNotice v-else-if="!data" :loading="loading" :error="error" disabled-on404 @retry="refresh"/>
  <template v-else>
   <LoadNotice v-if="error" compact :error="error" @retry="refresh"/>
   <template v-if="current==='runs'">
    <p v-if="data.unavailable?.length" class="wf-note warn" role="status">
      有 {{data.unavailable.length}} 条流程记录暂不可读，只显示可读取的记录。
    </p>
    <RunList v-if="data.runs.length||!data.unavailable?.length" :runs="data.runs"/>
   </template>
   <template v-else-if="current==='outputs'">
    <p v-if="data.unavailable?.length" class="wf-note warn" role="status">
      有 {{data.unavailable.length}} 条流程记录暂不可读，只显示可读取的产物。
    </p>
    <OutputsList v-if="data.runs.length||!data.unavailable?.length" :runs="data.runs"/>
   </template>
   <TaskGroups v-else :key="current" :mode="current" :runs="data.runs" @refresh="refresh"/>
  </template>
 </section>
</template>

<style scoped>
.wf .instance-views{flex-wrap:wrap;row-gap:4px}
</style>
