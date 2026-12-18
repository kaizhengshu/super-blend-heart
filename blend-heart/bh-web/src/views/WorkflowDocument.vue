<script setup>
import {computed,ref} from 'vue'
import {useRoute} from 'vue-router'
import {workflowApi} from '../workflows/client.js'
import {outputsOf} from '../workflows/shared/artifacts.js'
import {useResource} from '../workflows/shared/useResource.js'
import LoadNotice from '../workflows/shared/LoadNotice.vue'
import ArtifactDocumentPage from '../workflows/run/ArtifactDocumentPage.vue'
import '../workflows/workflow.css'
const route=useRoute()
const {value:run,loading,error,refresh}=useResource(async signal=>(await workflowApi.run(String(route.params.id),signal)).run)
const item=computed(()=>run.value&&typeof route.query.file==='string'?outputsOf(run.value).find(x=>x.key===route.query.file):null)
const back=computed(()=>({path:'/flows/instances/'+encodeURIComponent(String(route.params.id)),query:{tab:'outputs',...(typeof route.query.file==='string'&&{file:route.query.file})}}))
</script>
<template>
 <ArtifactDocumentPage v-if="item" :key="item.key" :item="item" :back="back" :start-edit="route.query.mode==='edit'"/>
 <main v-else class="wf document-missing">
  <router-link class="wf-btn" :to="back">返回产物列表</router-link>
  <LoadNotice v-if="!run" :loading="loading" :error="error" @retry="refresh"/>
  <div v-else class="wf-blank"><b>没有找到所选产物</b><span>它可能不属于当前跑次，或尚未生成。可回到列表重新选择。</span></div>
 </main>
</template>
<style scoped>
.document-missing{padding:20px;max-width:1080px;margin:auto}
</style>
