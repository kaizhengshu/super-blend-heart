<script setup>
import {computed,ref} from 'vue'
import DOMPurify from 'dompurify'
import MarkdownBody from '../MarkdownBody.vue'
import {documentFormat} from '../../workflows/shared/documentFormats.js'
const props=defineProps({name:{type:String,required:true},content:{type:String,default:''},binary:Boolean})
const original=ref(false),wrap=ref(true)
const format=computed(()=>documentFormat(props.name,props.binary))
const formatted=computed(()=>['html','markdown'].includes(format.value.mode))
const html=computed(()=>{
 if(format.value.mode!=='html'||original.value)return ''
 // Documentation preview only: no custom styles, links, external assets,
 // forms, scripts, iframes or navigation from the original document.
 const clean=DOMPurify.sanitize(props.content,{
  WHOLE_DOCUMENT:false, ALLOW_DATA_ATTR:false, ALLOW_ARIA_ATTR:false,
  ALLOWED_TAGS:['main','section','article','header','footer','div','span','p','pre','code','br','hr','blockquote','strong','em','b','i','u','s','h1','h2','h3','h4','h5','h6','ol','ul','li','dl','dt','dd','table','thead','tbody','tfoot','tr','th','td','caption','details','summary','sup','sub'],
  ALLOWED_ATTR:['colspan','rowspan','open']
 })
 return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><style>body{color:#202939;font:15px/1.75 system-ui,sans-serif;margin:20px;overflow-wrap:anywhere}table{border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:4px 8px}pre{white-space:pre-wrap;background:#f1f5f9;padding:10px}blockquote{border-left:3px solid #cbd5e1;margin-left:0;padding-left:12px}</style><body>'+clean+'</body></html>'
})
</script>
<template>
 <section class="doc-canvas">
  <div class="doc-controls">
   <span class="doc-kind">{{format.label}}</span>
   <div v-if="formatted" class="doc-switch" role="group" aria-label="文档显示方式">
    <button type="button" :aria-pressed="!original" @click="original=false">预览</button>
    <button type="button" :aria-pressed="original" @click="original=true">源代码</button>
   </div>
   <small v-if="format.mode==='html'&&!original">静态预览 · 不运行脚本、不加载外链</small>
   <label v-if="format.mode!=='binary'&&(!formatted||original)" class="doc-wrap">
    <input v-model="wrap" type="checkbox"/>自动换行
   </label>
  </div>
  <div v-if="format.mode==='binary'" class="doc-note">这是二进制文件，请在对应软件中打开。本页仅查看和编辑文本。</div>
  <MarkdownBody v-else-if="format.mode==='markdown'&&!original" :text="content"/>
  <iframe v-else-if="format.mode==='html'&&!original" class="doc-html" :srcdoc="html" sandbox="" referrerpolicy="no-referrer" title="HTML 静态预览"/>
  <pre v-else class="doc-code" :class="{'doc-nowrap':!wrap,'plain':format.mode==='text'}"><code>{{content}}</code></pre>
 </section>
</template>
<style scoped>
.doc-canvas{width:min(100%,1120px);margin-inline:auto;min-width:0}
.doc-controls{display:flex;align-items:center;flex-wrap:wrap;min-height:32px;gap:7px;margin-bottom:6px;font-size:12px}
.doc-kind,.doc-note{padding:3px 7px;background:var(--bh-paper,#f4f6fa);border:1px solid var(--bh-line,#dfe5ee);border-radius:5px}.doc-wrap{margin-left:auto;display:flex;align-items:center;gap:4px}
.doc-switch{display:inline-flex;border:1px solid var(--bh-line);border-radius:6px;overflow:hidden}
.doc-switch button{padding:4px 9px;background:var(--bh-surface);border:0;color:var(--bh-text-muted,#536074)}
.doc-switch button[aria-pressed=true]{background:var(--bh-primary-soft);color:var(--bh-primary,#3744a7);font-weight:650}
.doc-canvas .md-body,.doc-code,.doc-html{margin:0;background:var(--bh-surface);border:1px solid var(--bh-line);border-radius:9px;padding:clamp(12px,2.8vw,28px);color:var(--bh-ink);font-size:15px;line-height:1.8;max-width:100%;overflow:auto}
.doc-canvas .md-body :deep(h1){font-size:25px;margin-bottom:.6em}
.doc-canvas .md-body :deep(table){display:block;max-width:100%;overflow-x:auto}
.doc-code{font-size:13px;white-space:pre-wrap;overflow-wrap:anywhere}
.doc-code code{color:inherit;font:inherit}
.doc-code.plain{font-size:14px}
.doc-code.doc-nowrap{white-space:pre;overflow-wrap:normal}
.doc-html{display:block;padding:0;width:100%;height:max(430px,calc(100dvh - 225px))}
</style>
