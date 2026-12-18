<script setup>
import {computed} from 'vue'
import {phases} from '../present.js'

const node=defineModel({type:Object,required:true})
const props=defineProps({stages:{type:Array,default:()=>[]},phaseLabels:Object,steps:{type:Array,default:()=>[]}})
const outputs=computed(()=>node.value.artifactOutputs||[])
const consumers=key=>props.steps.flatMap(step=>step.nodes).filter(item=>item.inputRefs?.some(
  ref=>ref.type==='artifact'&&ref.nodeId===node.value.id&&ref.key===key
)).map(item=>item.name)
const defaultReport=()=>node.value.expected?.trim()||'工作记录.md'
function add(){
  node.value.artifactOutputs=[...outputs.value,{
    key:'',kind:node.value.kind==='pack'?'topic':'report',
    relativePath:node.value.kind==='pack'?'':defaultReport(),
    ...(props.stages.length?{phase:props.stages[0]}:{})
  }]
}
function remove(index){
  const rest=outputs.value.filter((_,i)=>i!==index)
  if(rest.length)node.value.artifactOutputs=rest
  else delete node.value.artifactOutputs
}
function changeKind(item,kind){
  item.kind=kind
  item.relativePath=kind==='report'?defaultReport():''
}
</script>
<template>
  <details class="wf-fold" :open="Boolean(outputs.length)">
    <summary>标准交接产物 · {{outputs.length}}</summary>
    <div class="wf-stack">
      <small v-if="node.sharedFiles?.length">此节点仍有旧版交接文件。清空旧版清单才能添加标准交接项。</small>
      <small>在这里声明必交产物。通过节点验收后，只有显式订阅该标识的下游才收到对应版本。节点指令里的补充产物不自动成为协议。</small>
      <fieldset v-for="(item,index) in outputs" :key="index" class="wf-stack slot">
        <legend>交接项 {{index+1}}</legend>
        <label class="wf-field">交接标识
          <input v-model.trim="item.key" class="wf-input" maxlength="96" placeholder="如 design.spec" autocomplete="off"/>
        </label>
        <label class="wf-field">来源
          <select :value="item.kind" class="wf-input" @change="changeKind(item,$event.target.value)">
            <option v-if="node.kind==='pack'" value="topic">Pack 题目文件</option>
            <option value="report">节点回执正文</option>
          </select>
        </label>
        <label v-if="stages.length||item.phase" class="wf-field">产出阶段
          <select class="wf-input" v-model="item.phase">
            <option v-if="!item.phase" :value="undefined" disabled>选择产出阶段</option>
            <option v-if="item.phase&&!stages.includes(item.phase)" :value="item.phase">{{phases[item.phase]||item.phase}}（当前不可用）</option>
            <option v-for="stage in stages" :key="stage" :value="stage">{{phaseLabels?.[stage]?.label||phases[stage]||stage}}</option>
          </select>
        </label>
        <label class="wf-field">{{item.kind==='topic'?'题内相对路径':'回执文件名'}}
          <input v-model.trim="item.relativePath" class="wf-input" maxlength="230" :placeholder="item.kind==='topic'?'如 设计/接口.md':'如 工作记录.md'" autocomplete="off"/>
        </label>
        <small>{{consumers(item.key).length?'接收节点：'+consumers(item.key).join('、'):'还没有下游订阅'}}</small>
        <button type="button" class="wf-btn small link remove" @click="remove(index)">移除此交接项</button>
      </fieldset>
      <button type="button" class="wf-btn small add" :disabled="Boolean(node.sharedFiles?.length)||outputs.length>=24" @click="add">添加交接项</button>
    </div>
  </details>
</template>
<style scoped>
.slot{min-inline-size:0;border:1px solid var(--bh-line);border-radius:var(--bh-radius-sm);margin:0;padding:9px;gap:7px}
.slot legend{padding-inline:4px;color:var(--wf-muted);font-size:12px}
.add,.remove{align-self:flex-start}
</style>
