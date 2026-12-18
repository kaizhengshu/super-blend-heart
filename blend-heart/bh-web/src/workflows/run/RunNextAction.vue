<script setup>
import {computed,ref,watch} from 'vue'
import {ArrowDown,ArrowRight} from '@element-plus/icons-vue'
const props=defineProps({items:{type:Array,required:true},busy:Boolean,readBusy:Boolean,selected:String})
defineEmits(['open'])
const expanded=ref(false)
const primary=computed(()=>props.items[0])
const total=computed(()=>props.items.filter(i=>i.button).length)
watch(()=>props.items.length,n=>{if(n<2)expanded.value=false})
</script>
<template>
 <section v-if="primary" class="run-next" aria-label="下一步处理" :class="{quiet:!primary.button||primary.key.startsWith('window:'),uncertain:primary.level==='uncertain'}">
  <div class="run-next-line">
   <div class="run-next-message">
    <div class="run-next-title">
     <span class="run-next-tag">{{primary.button?(primary.key.startsWith('window:')?'调度状态':'下一步'):'调度状态'}}</span>
     <b>{{primary.title}}</b><span v-if="primary.node" class="run-next-node">· {{primary.node}}</span>
    </div>
    <p v-if="primary.detail" class="run-next-detail">{{primary.detail}}</p>
    <p v-if="primary.hint" class="run-next-hint">{{primary.hint}}</p>
   </div>
   <div class="run-next-tools">
    <button v-if="primary.button" type="button" class="wf-btn small" :class="{primary:!primary.key.startsWith('window:')}"
      :disabled="busy && primary.action!=='node'" :aria-current="primary.action==='node'&&selected===primary.id?'true':undefined"
      :aria-label="primary.key.startsWith('advance:')?'暂不能提前 · '+primary.detail:undefined" @click="$emit('open',primary)">
      {{primary.button}}<ArrowRight/>
    </button>
    <button v-if="primary.secondary" type="button" class="wf-btn small" :disabled="primary.secondary.action==='refresh'?readBusy:busy" @click="$emit('open',primary.secondary)">{{primary.secondary.button}}</button>
    <button v-if="items.length>1" type="button" class="wf-btn small" :aria-expanded="expanded" @click="expanded=!expanded">
     {{expanded?'收起清单':`全部待处理（${total}）`}}<ArrowDown/>
    </button>
   </div>
  </div>
  <ul v-if="expanded" class="run-next-list" aria-label="全部待处理">
   <li v-for="item in items.slice(1)" :key="item.key" class="run-next-line">
    <div class="run-next-message">
     <div class="run-next-title"><b>{{item.title}}</b><span v-if="item.node" class="run-next-node">· {{item.node}}</span></div>
     <p v-if="item.detail" class="run-next-detail">{{item.detail}}</p>
     <p v-if="item.hint" class="run-next-hint">{{item.hint}}</p>
    </div>
    <button v-if="item.button" type="button" class="wf-btn small" :disabled="busy&&item.action!=='node'"
      :aria-current="item.action==='node'&&selected===item.id?'true':undefined" @click="$emit('open',item)">{{item.button}}</button>
   </li>
  </ul>
 </section>
</template>
<style scoped>
.run-next{border:1px solid var(--bh-line);border-left:3px solid var(--wf-accent);border-radius:8px;background:var(--bh-surface);color:var(--bh-ink);min-width:0}
.run-next.uncertain{border-left-color:var(--bh-warn,#b97616)}
.run-next.quiet{border-left-color:var(--bh-line)}
.run-next-line{display:flex;align-items:center;justify-content:space-between;gap:5px 12px;padding:7px 10px;min-width:0}
.run-next-title{display:flex;flex-wrap:wrap;align-items:baseline;gap:5px;font-size:13px}
.run-next-tag{font-size:11px;padding:2px 5px;border-radius:4px;color:var(--wf-accent);background:var(--bh-primary-soft)}
.run-next-node,.run-next-detail{color:var(--wf-muted);overflow-wrap:anywhere}
.run-next-detail{font-size:12px;line-height:1.45;margin:3px 0 0;max-height:3.1em;overflow:auto}
.run-next-hint{margin:4px 0 0;font-size:12px;line-height:1.45;color:var(--bh-ink);overflow-wrap:anywhere}
.run-next-tools{display:flex;flex-wrap:wrap;gap:5px;flex:none}
.run-next-list{list-style:none;padding:0;margin:0;max-height:min(34vh,275px);overflow:auto;border-top:1px solid var(--bh-line)}
.run-next-list li+li{border-top:1px solid var(--bh-line)}
@media(max-width:680px){.run-next-line{align-items:flex-start;flex-wrap:wrap}.run-next-tools{flex:0 1 auto}}
</style>
