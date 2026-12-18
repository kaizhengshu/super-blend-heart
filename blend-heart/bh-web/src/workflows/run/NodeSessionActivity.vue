<script setup>
import {ArrowRight} from '@element-plus/icons-vue'
import {dateOf} from '../present.js'

defineProps({messages:{type:Array,required:true},open:Boolean,live:Boolean})
const emit=defineEmits(['toggle'])
</script>
<template>
 <article class="message-activity">
   <details class="activity" :open="open">
     <summary @click.prevent="emit('toggle')">
       <ArrowRight class="activity-arrow" aria-hidden="true"/>
       <span v-if="live" class="activity-dot" aria-hidden="true"></span>
       <span class="activity-label">{{live?'正在调用工具…':'工具处理记录'}}</span>
       <small>{{messages.length}} 条</small>
     </summary>
     <ol class="activity-list">
       <li v-for="message in messages" :key="message.id">
         <span>{{message.text}}</span><time v-if="message.at" :datetime="message.at">{{dateOf(message.at)}}</time>
       </li>
     </ol>
   </details>
 </article>
</template>
<style scoped>
.activity {color:var(--bh-ink-soft);font-size:12px}
.activity summary{display:flex;align-items:center;gap:7px;min-height:28px;width:fit-content;max-width:100%;list-style:none;cursor:pointer;user-select:none;line-height:1.4}
.activity summary::-webkit-details-marker{display:none}
.activity summary:hover .activity-label{text-decoration:underline}
.activity summary:focus-visible{outline:2px solid var(--bh-primary);outline-offset:2px;border-radius:4px}
.activity-arrow{width:13px;height:13px;flex:none;transition:transform .15s ease}
.activity[open] .activity-arrow{transform:rotate(90deg)}
.activity-dot{width:6px;height:6px;flex:none;border-radius:50%;background:var(--bh-primary);animation:activity-pulse 1.4s ease-in-out infinite}
.activity small{white-space:nowrap;font-size:11px;opacity:.8}
.activity-list{display:grid;gap:8px;margin:3px 0 0 6px;padding:3px 0 3px 13px;border-left:1px solid var(--bh-line);list-style:none}
.activity-list li{display:flex;align-items:baseline;justify-content:space-between;flex-wrap:wrap;column-gap:10px;row-gap:2px}
.activity-list li span{min-width:0;overflow-wrap:anywhere}
.activity-list time{font-size:11px;opacity:.8;white-space:nowrap}
@keyframes activity-pulse{50%{opacity:.3}}
@media (prefers-reduced-motion:reduce){.activity-dot{animation:none}.activity-arrow{transition:none}}
</style>
