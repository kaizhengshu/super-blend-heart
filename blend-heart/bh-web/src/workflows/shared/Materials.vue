<script setup>
import {ref,computed,shallowRef,onBeforeUnmount} from 'vue'
import { FolderOpened, DocumentAdd, Close, Document } from '@element-plus/icons-vue'
import { messageOf,workflowApi } from '../client.js'
import { useAutoReloadGuard } from '../../composables/useAutoReloadGuard.js'
import { fileSize } from '../present.js'
import { roles, collectFiles, readFile, checkSize, sumSize } from './materials.js'
import FlowDialog from './FlowDialog.vue'

const model=defineModel({type:Array,default:()=>[]})
const props=defineProps({allowRequirement:Boolean,readonly:Boolean,disabled:Boolean,single:Boolean})
const input=ref(),folder=ref()
const pending=ref([]),skipped=ref([])
const dialog=ref(false),error=ref(''),busy=ref(false),selected=shallowRef(null)
const preview=ref(''),newError=ref('')
// Picked files remain browser-local until the import finishes.
useAutoReloadGuard(()=>pending.value.length>0||busy.value)
let controller
const allowed=computed(()=>Object.entries(roles).filter(([key])=>props.allowRequirement||key!=='requirement'))

function choose(e){
 const {accepted,skipped:ignored}=collectFiles([...e.target.files],model.value,props.allowRequirement)
 e.target.value=''
 if(!accepted.length&&!ignored.length)return
 pending.value=accepted
 skipped.value=ignored
 error.value=''
 dialog.value=true
}
function cancel(){
 controller?.abort()
 pending.value=[]
 skipped.value=[]
 dialog.value=false
}
async function view(file){
 selected.value=file
 newError.value=''
 preview.value=''
 const c=controller=new AbortController()
 try{
   const content=file.file?await readFile(file.file):(await workflowApi.material(file.digest,c.signal)).content
   if(!c.signal.aborted)preview.value=content
 }catch(e){if(!c.signal.aborted)newError.value=messageOf(e)}
}
async function save(){
 if(busy.value)return
 busy.value=true
 error.value=''
 const c=controller=new AbortController()
 try{
   checkSize([...model.value,...pending.value])
   if([...model.value,...pending.value].filter(x=>x.role==='requirement').length>1)throw new Error('请选择一个主需求，其他文件可以作为参考资料。')
   const output=[]
   for(const file of pending.value){
     const content=await readFile(file.file)
     if(c.signal.aborted)return
     const {material}=await workflowApi.upload({name:file.name,role:file.role,content},c.signal)
     if(!material?.digest)throw new Error(file.name+' 未取得有效版本，请重新导入。')
     output.push(material)
   }
   if(!c.signal.aborted){model.value=[...model.value,...output]; cancel()}
 }catch(e){if(!c.signal.aborted)error.value=messageOf(e)}
 finally{busy.value=false}
}
onBeforeUnmount(()=>controller?.abort())
</script>
<template>
 <section class="wf-stack material-group">
  <div v-if="!readonly&&(!single||!model.length)" class="wf-row">
   <input ref="input" type="file" :multiple="!single" hidden aria-label="添加文件" @change="choose"/>
   <input v-if="!single" ref="folder" type="file" webkitdirectory multiple hidden aria-label="添加文件夹" @change="choose"/>
   <button type="button" class="wf-btn small" :disabled="disabled" @click="input.click()"><DocumentAdd/>添加文件</button>
   <button v-if="!single" type="button" class="wf-btn small" :disabled="disabled" @click="folder.click()"><FolderOpened/>导入文件夹</button>
   <small v-if="model.length">{{model.length}} 份 · {{fileSize(sumSize(model))}}</small>
  </div>
  <div v-for="(file,i) in model" :key="file.name+file.digest" class="wf-row single">
   <Document class="wf-icon"/>
   <div class="wf-flex">
    <button type="button" class="filename" :title="file.name" @click="view(file)">{{file.name}}</button>
    <small>{{roles[file.role]}} · {{fileSize(file.size)}}<span :title="file.digest"> · {{file.digest?.slice(0,10)}}</span></small>
   </div>
   <button v-if="!readonly" type="button" class="wf-btn icon link" :aria-label="'移除 '+file.name" :disabled="disabled" @click="model=model.filter((_,index)=>index!==i)"><Close/></button>
  </div>
  <FlowDialog v-if="dialog" title="选择要导入的资料" :busy="busy" @close="cancel">
   <div class="wf-stack">
    <small>只将以下文件保存到本机 BH。限 UTF-8 文本，每份 256 KB 以内，合计不超过 2 MB。请排除凭据和私密文件。</small>
    <details v-if="skipped.length" class="wf-fold" :open="!pending.length"><summary>已忽略 {{skipped.length}} 份文件</summary>
      <p v-for="(item,i) in skipped" :key="i">{{item.name}} · {{item.reason}}</p>
    </details>
    <div v-for="(item,i) in pending" :key="item.name" class="wf-row single">
      <div class="wf-flex">
       <button type="button" class="filename" :disabled="busy" @click="view(item)">{{item.name}}</button>
       <small>{{fileSize(item.size)}}</small>
      </div>
      <select v-if="!single" v-model="item.role" class="wf-input role" :disabled="busy" :aria-label="'文件用途 '+item.name">
        <option v-for="[key,label] in allowed" :value="key" :key="key">{{label}}</option>
      </select>
      <button class="wf-btn icon" type="button" :aria-label="'移除 '+item.name" :disabled="busy" @click="pending.splice(i,1)"><Close/></button>
    </div>
    <div v-if="error" role="alert" class="wf-note bad">{{error}}</div>
   </div>
   <template #footer>
    <button type="button" class="wf-btn" :disabled="busy" @click="cancel">取消</button>
    <button type="button" class="wf-btn primary" :disabled="busy||!pending.length" @click="save">{{busy?'正在导入…':'导入选中资料'}}</button>
   </template>
  </FlowDialog>
  <FlowDialog v-if="selected" :title="selected.name" wide @close="controller?.abort();selected=null">
    <p v-if="newError" role="alert" class="wf-note bad">{{newError}}</p>
    <pre v-else class="wf-prose">{{preview||'读取中…'}}</pre>
  </FlowDialog>
 </section>
</template>
<style scoped>
.material-group{gap:7px}
.single{background:var(--bh-surface-raised);border-radius:var(--bh-radius-sm);padding:7px 10px}
.single small{display:block}
.single .filename{max-width:100%;text-align:left;border:0;padding:0;background:none;display:block;color:var(--wf-accent);font-size:13px;font-weight:600;overflow-wrap:anywhere}
.single .filename:hover{text-decoration:underline}
.single .role{width:104px;font-size:13px;padding:6px}
</style>
