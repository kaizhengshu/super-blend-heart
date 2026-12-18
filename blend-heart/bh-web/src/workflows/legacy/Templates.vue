<script setup>
import {getSuperAgentTemplates} from "../../api.js"
import {useResource} from "../shared/useResource.js"
import LoadNotice from "../shared/LoadNotice.vue"
import {sourceOf} from "../present.js"
const {value,loading,error,refresh}=useResource(()=>getSuperAgentTemplates())
</script>
<template>
 <header class="wf-head"><div><h1>旧版模板</h1><p>只读查看原有定义，旧实例保留原记录。</p></div><router-link to="/flows/templates" class="wf-btn">返回模板库</router-link></header>
 <LoadNotice v-if="!value" :error="error" :loading="loading" disabled-on404 @retry="refresh"/>
 <template v-else>
  <div v-if="!value.templates?.length" class="wf-blank wf-card">暂无旧版模板</div>
  <details v-for="(item,i) in value.templates" :key="i" class="wf-card wf-fold old-template">
    <summary>{{item.name}} · {{sourceOf(item)}} · v{{item.version}}</summary>
    <p>{{item.description}}</p><small>{{item.id}}</small>
    <ol><li v-for="n in item.nodes" :key="n.id"><b>{{n.name}}</b><p class="wf-prose">{{n.prompt||n.entryPrompt}}</p></li></ol>
  </details>
 </template>
</template>
<style scoped>.old-template{padding:14px 18px}.old-template li{margin-bottom:14px}</style>
