<script setup>
import {computed} from 'vue'
import {phases} from '../present.js'
import {nextHandoffKey} from '../shared/handoffSettings.js'

const node=defineModel({type:Object,required:true})
const props=defineProps({stages:{type:Array,default:()=>[]},phaseLabels:Object,steps:{type:Array,default:()=>[]}})
const outputs=computed(()=>node.value.artifactOutputs||[])
const consumers=key=>props.steps.flatMap(step=>step.nodes).filter(item=>item.inputRefs?.some(
  ref=>ref.type==='artifact'&&ref.nodeId===node.value.id&&ref.key===key
)).map(item=>item.name)
const defaultReport=()=>node.value.expected?.trim()||'工作记录.md'
function add(){
  const reserved=props.steps.flatMap(step=>step.nodes).flatMap(item=>(item.inputRefs||[]).filter(ref=>ref.type==='artifact'&&ref.nodeId===node.value.id).map(ref=>ref.key))
  node.value.artifactOutputs=[...outputs.value,{
    key:nextHandoffKey(outputs.value,reserved),kind:node.value.kind==='pack'?'topic':'report',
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
  item.relativePath=kind==='report'?defaultReport():kind==='manifest'?'handoff/files.json':''
  if(kind==='manifest'){item.scope='';item.maxFiles=12}
  else {delete item.scope;delete item.maxFiles}
}
</script>
<template>
  <details class="wf-fold" :open="Boolean(outputs.length)">
    <summary>机器交接 · {{outputs.length}}</summary>
    <div class="wf-stack">
      <small v-if="node.sharedFiles?.length">此节点仍有旧版交接文件。清空旧版清单才能添加标准交接项。</small>
      <small>在模板里配置一次。节点通过验收后，已选择接收此项的下游会自动收到对应版本。仅供人查看或提示词里的补充产物不会自动传给下游。</small>
      <fieldset v-for="(item,index) in outputs" :key="index" class="wf-stack slot">
        <legend>交接项 {{index+1}}</legend>
        <label class="wf-field">{{item.kind==='manifest'?'清单路径':item.kind==='topic'?'题内相对路径':'回执文件名'}}
          <input v-model.trim="item.relativePath" class="wf-input" maxlength="230" :placeholder="item.kind==='manifest'?'如 handoff/files.json':item.kind==='topic'?'如 设计/接口.md':'如 工作记录.md'" autocomplete="off"/>
        </label>
        <label class="wf-field">来源
          <select :value="item.kind" class="wf-input" :disabled="Boolean(consumers(item.key).length)" @change="changeKind(item,$event.target.value)">
            <option v-if="node.kind==='pack'" value="topic">Pack 题目文件</option>
            <option value="report">节点回执正文</option>
            <option v-if="node.kind==='pack'" value="manifest">按清单交接多个 Pack 文件</option>
          </select>
        </label>
        <label v-if="stages.length||item.phase" class="wf-field">产出阶段
          <select class="wf-input" v-model="item.phase">
            <option v-if="!stages.length" :value="undefined">节点完成时</option>
            <option v-else-if="!item.phase" :value="undefined" disabled>选择产出阶段</option>
            <option v-if="item.phase&&!stages.includes(item.phase)" :value="item.phase">{{phases[item.phase]||item.phase}}（当前不可用）</option>
            <option v-for="stage in stages" :key="stage" :value="stage">{{phaseLabels?.[stage]?.label||phases[stage]||stage}}</option>
          </select>
        </label>
        <small v-if="!stages.length&&item.phase">当前 Pack 没有分阶段产出。请选择「节点完成时」；接收节点与交接标识保持不变，新 Pack 仍须产出此处约定的文件。</small>
        <small v-else-if="node.kind==='pack'&&!stages.length">产出阶段：节点完成时</small>
        <template v-if="item.kind==='manifest'">
          <label class="wf-field">允许交接的目录
            <input v-model.trim="item.scope" class="wf-input" maxlength="230" placeholder="如 design/share" autocomplete="off"/>
          </label>
          <small>Pack 把本轮要交的文件写进清单，例如 <code>{"files":["design/share/方案.md"]}</code>。只传此目录内、列在清单上的文件；清单本身不传。</small>
          <label class="wf-field">文件数量上限
            <input type="number" v-model.number="item.maxFiles" class="wf-input" min="1" max="12" step="1"/>
          </label>
        </template>
        <details class="wf-fold">
          <summary>高级 · 交接标识</summary>
          <label v-if="!item.key" class="wf-field">修复缺失的交接标识
            <input v-model.trim.lazy="item.key" class="wf-input" maxlength="96" placeholder="如 design.spec" autocomplete="off"/>
          </label>
          <small v-else><code>{{item.key}}</code> · 文件改名不会改变此标识。</small>
        </details>
        <small>{{consumers(item.key).length?'接收节点：'+consumers(item.key).join('、')+'。如需更改来源类型或移除此项，请先取消下游接收。':'还没有下游订阅'}}</small>
        <button type="button" class="wf-btn small link remove" :disabled="Boolean(consumers(item.key).length)" @click="remove(index)">移除此交接项</button>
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
