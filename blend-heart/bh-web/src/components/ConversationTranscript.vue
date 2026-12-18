<script setup>
import {computed,ref} from 'vue'
import MarkdownBody from './MarkdownBody.vue'
import NodeSessionActivity from '../workflows/run/NodeSessionActivity.vue'
import {sessionRows,isLiveActivity,activityOpen,toggleActivity} from '../workflows/run/sessionActivity.js'
import {dateOf} from '../workflows/present.js'

const props=defineProps({
 messages:{type:Array,default:()=>[]},openActivities:Object,status:String,readonly:Boolean,
 loading:Boolean,loadingText:{type:String,default:'正在读取会话…'},errorText:String,
 emptyText:{type:String,default:'暂时没有消息'},roleLabels:{type:Object,default:()=>({})},framed:Boolean,
})
defineEmits(['scroll'])
const viewport=ref()
const localActivity=ref(new Set())
const expanded=computed(()=>props.openActivities||localActivity.value)
const rows=computed(previous=>sessionRows(props.messages,previous))
const roles={user:'你',assistant:'助手',system:'系统',tool:'工具',agent:'助手'}
defineExpose({getViewport:()=>viewport.value})
</script>
<template>
 <div ref="viewport" class="conversation-transcript" :class="{framed}" data-conversation-transcript
   aria-label="会话消息" @scroll="$emit('scroll')">
  <slot name="before"/>
  <template v-for="row in rows" :key="row.key">
   <NodeSessionActivity v-if="row.activity" :messages="row.messages"
    :open="activityOpen(row,expanded)" :live="isLiveActivity(row,rows.at(-1),status,readonly)"
    @toggle="toggleActivity(row,expanded)"/>
   <article v-else class="transcript-message" :class="{mine:row.message.role==='user'}">
    <header class="transcript-meta"><strong>{{row.message.label||roleLabels[row.message.role]||roles[row.message.role]||'会话'}}</strong>
     <time v-if="row.message.at||row.message.atLabel" :datetime="row.message.at">{{row.message.atLabel||dateOf(row.message.at)}}</time>
    </header>
    <MarkdownBody v-if="['assistant','agent'].includes(row.message.role)" :text="row.message.text" :pending="row.message.streaming"/>
    <p v-else>{{row.message.text}}</p>
   </article>
  </template>
  <p v-if="errorText" class="transcript-error" role="alert">{{errorText}}</p>
  <div v-else-if="!rows.length&&(loading||emptyText)" class="transcript-empty" role="status">{{loading?loadingText:emptyText}}</div>
  <slot name="after"/>
 </div>
</template>
<style scoped>
.conversation-transcript{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:16px;scrollbar-width:thin;color:var(--bh-ink)}
.conversation-transcript.framed{border:1px solid var(--bh-line);border-radius:var(--bh-radius-sm,8px);background:var(--bh-surface,#fff)}
.transcript-message{display:grid;grid-template-columns:minmax(0,1fr);gap:7px;font-size:13px}
.transcript-meta{display:flex;align-items:baseline;gap:6px;flex-wrap:wrap}
.transcript-meta time{font-size:11px;color:var(--bh-ink-soft)}
.transcript-message p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.6}
.conversation-transcript :deep(article+article){margin-top:17px}
.conversation-transcript :deep(article+article.message-activity){margin-top:9px}
.conversation-transcript :deep(article.message-activity+article){margin-top:11px}
.transcript-message.mine .transcript-meta{justify-content:flex-end}
.transcript-message.mine p{justify-self:end;max-width:94%;padding:9px 12px;background:var(--bh-primary-soft,#edf4fa);border-radius:10px 2px 10px 10px}
.transcript-empty{padding:28px 8px;text-align:center;color:var(--bh-ink-soft);font-size:13px}
.transcript-error{padding:8px 10px;margin:8px 0 0;color:var(--bh-danger,#a32e34);white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-width:540px){.conversation-transcript{padding:12px}}
</style>
