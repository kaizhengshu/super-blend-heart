<script setup>
import DocumentOpenLink from '../shared/DocumentOpenLink.vue'
import {ref} from 'vue'
import {ArrowRight,Check,Document,Warning} from '@element-plus/icons-vue'
import {attention,dateOf,nodesOf,pendingIssue,phases,stateText,titleOf,toneOf} from '../present.js'
import {outputsOf,groups} from '../shared/artifacts.js'

// RunInfo holds a snapshot for the lifetime of this dialog. Never infer a
// successful delivery from the last event, a file's name or a Git revision.
const {run}=defineProps({run:{type:Object,required:true}})
defineEmits(['select','output'])
const nodes=nodesOf(run.template)
const state=n=>run.nodes[n.id]
const files=outputsOf(run).filter(item=>item.file)
const current=files.filter(item=>!item.historical)
const directory=ref(),expanded=ref(new Set())
function showFiles(){
 directory.value?.focus({preventScroll:true})
 directory.value?.scrollIntoView({block:'start'})
}
const finished=nodes.filter(n=>state(n).status==='done').length
const skipped=nodes.filter(n=>state(n).status==='skipped').length
const waiting=attention(run)
const conflict=run.conflicts?.[0]
const issue=run.evidenceIssue||(['pending','incomplete'].includes(run.delivery?.status)&&{
 nodeId:run.delivery.nodeId,message:run.delivery.error||'交付报告待归档'
})||(conflict&&{nodeId:conflict.entries?.[0]?.nodeId,message:'并行节点对「'+conflict.key+'」的交接结果不一致，请核对各分支。'})
const problem=issue?.message||pendingIssue(run)
const pending=waiting.filter(n=>n.id!==issue?.nodeId)
const deciding=!waiting.length&&nodes.find(n=>state(n).decision)
function statusLabel(){
 if(run.delivery?.status==='pending')return '待归档'
 if(run.evidenceIssue||run.delivery?.status==='incomplete')return '交付待核实'
 if(problem)return '待处理'
 if(run.status==='review')return deciding?stateText(state(deciding)):'待处理'
 return stateText(run)
}
const completed=run.status==='done'&&!problem
const archived=completed&&run.delivery?.status==='published'
const latest=[...run.template.steps].reverse().map(step=>step.nodes.filter(n=>
 n.scriptId!=='delivery'&&state(n).receipt?.summary&&state(n).status!=='skipped'
)).find(list=>list.length)||[]
function excerpt(text,limit=110){
 const short=String(text||'').replace(/[\da-f]{32,}/ig,v=>v.slice(0,8)+'…').replace(/\s+/g,' ').trim()
 return short.length>limit?short.slice(0,limit)+'…':short
}
function decisionText(record,peer=false){
 const ai=record?.via==='ai'||record?.by==='ai'
 return peer?(ai?'AI 复核':'人工复核'):(ai?'AI 代批':'人工确认')
}
const decisions=[]
function recordDecision(node,record,action,phase){
 if(!record||record.outcome==='reject')return
 const label=[node.name,phases[phase]].filter(Boolean).join(' · ')
 const same=decisions.find(row=>row.action===action&&row.record.note===record.note&&row.record.at===record.at&&
   !row.record.minutes&&!record.minutes&&!row.record.checked?.length&&!record.checked?.length)
 if(same)same.names.push(label)
 else decisions.push({names:[label],record,action})
}

const workspaces=new Map(),systems=new Set([...(run.inputs?.systemIds||[]),...nodes.map(n=>n.systemId).filter(Boolean)])
function recordWorkspace(node,attempt){
 const receipt=attempt.receipt||{},execution=attempt.execution||{}
 const fallback=node.systemId||(run.inputs?.systemIds?.length===1?run.inputs.systemIds[0]:null)
 const git=receipt.git?.length?receipt.git:execution.git
 const before=!receipt.git?.length
 const sources=git?.length?git:(receipt.branch||receipt.commit||execution.branch)?[{
  systemId:fallback||node.name,branch:receipt.branch||execution.branch,commit:receipt.commit||execution.commit
 }]:[]
 for(const g of sources){
   const id=g.systemId||fallback||node.name
   systems.delete(id)
   workspaces.set([id,g.branch,g.commit].join('\n'),{...g,systemId:id,before:before&&!!git?.length})
 }
}
const history=[]
for(const n of nodes){
 const s=state(n)
 for(const [index,past] of (s.history||[]).entries()){
   if(s.phaseSources?.includes(past.attempt)){
     recordDecision(n,past.approval,decisionText(past.approval),past.phase)
     recordWorkspace(n,past)
     continue
   }
   const rejected=[past.approval,past.peer].find(r=>r?.outcome==='reject')
   const result=rejected?'退回':past.receipt?.outcome==='question'?'提问':
     past.receipt?.outcome==='reject'?'未通过':past.status==='failed'||past.receipt?.outcome==='fail'?'失败':'已替换'
   const artifacts=files.filter(f=>f.historical&&f.node.id===n.id&&f.attempt.attempt===past.attempt)
   const next=s.history[index+1]||s
   history.push({node:n,past,result,artifacts,note:rejected?.note||past.receipt?.summary||past.reason,feedback:next.note})
 }
 recordWorkspace(n,s)
 if(s.peer)recordDecision(n,s.peer,decisionText(s.peer,true))
 if(s.approval)recordDecision(n,s.approval,decisionText(s.approval))
 if(s.reuse)recordDecision(n,s.reuse,s.reuse.by==='human'?'人工确认沿用':'AI 判断沿用')
}
history.sort((a,b)=>String(b.past.at||'').localeCompare(String(a.past.at||'')))
const projects=[...workspaces.values(),...Array.from(systems,systemId=>({systemId}))]
const uncommitted=projects.some(g=>g.dirty===true)
const summary=latest.filter(n=>!waiting.includes(n)&&n.id!==issue?.nodeId)
function verifiedAcceptance(node){
 const s=state(node), receipt=s.receipt, program=receipt?.program
 if(!completed||s.status!=='done'||receipt?.outcome!=='pass'||receipt.verificationIssue)return false
 // A script success or another node's sign-off is not evidence that this
 // submission passed a business gate. Only current, matching gate receipts
 // can give the positive review label; independent decisions stay below.
 const sameRule=node.documentRule&&program?.rule===node.documentRule
 const sameMinimum=node.minCases&&program?.minimum===node.minCases
 if(program?.status==='passed'&&(sameRule||sameMinimum))return true
 return node.loop?.judge==='program'&&s.loopDecision?.by==='program'&&s.loopDecision.passed===true&&
   receipt.loopCheck?.status==='passed'&&receipt.loopCheck.minimum===node.loop.minimum
}
const reviewStates=new Map(summary.map(node=>[node.id,Boolean(verifiedAcceptance(node))]))
const allSummariesVerified=summary.length>0&&[...reviewStates.values()].every(Boolean)
function reviewLabel(node){
 if(!completed)return ''
 if(reviewStates.get(node.id))return ''
 return node.documentRule||node.minCases||node.loop?.judge||node.manual||node.peerReview||node.designGate
   ?'本次没有可核实的程序验收通过证据':'未配置业务验收'
}
const outstanding=nodes.filter(n=>state(n).decision||['running','waiting'].includes(state(n).status))
</script>
<template>
 <article class="run-report">
   <div class="report-heading">
     <h3>{{excerpt(titleOf(run),90)}}</h3>
     <span class="wf-pill" :data-tone="problem?'amber':deciding?'primary':toneOf(run)"><i/>{{statusLabel()}}</span>
   </div>
   <div class="report-meta">
     <span>{{run.template.name}} · v{{run.template.version}}</span>
     <span>{{finished}} 个节点完成<span v-if="skipped">，{{skipped}} 个跳过</span></span>
     <span v-if="archived">已归档</span>
     <button v-if="current.length" type="button" class="jump shortcut" @click="showFiles">{{current.length}} 份产物<ArrowRight/></button>
     <time v-if="run.updatedAt||run.createdAt">截至 {{dateOf(run.updatedAt||run.createdAt)}}</time>
   </div>

   <section v-if="problem||pending.length" class="report-block needs">
     <h4><Warning class="wf-icon"/>需要处理</h4>
     <div v-if="problem" class="report-row">
       <p>{{problem}}</p>
       <button v-if="issue?.nodeId" type="button" class="wf-btn small" @click="$emit('select',issue.nodeId)">核对节点<ArrowRight/></button>
     </div>
     <div v-for="n of pending" :key="n.id" class="report-row">
       <p><b>{{stateText(state(n))}}</b>　{{excerpt(state(n).reason||n.name,180)}}</p>
       <button type="button" class="wf-btn small" @click="$emit('select',n.id)">{{n.name}}<ArrowRight/></button>
     </div>
   </section>
   <section v-else-if="!completed&&outstanding.length&&run.status!=='stopped'" class="report-block">
     <h4>当前进度</h4>
     <div v-for="n of outstanding" :key="n.id" class="report-row">
       <p>{{stateText(state(n))}} · {{excerpt(state(n).reason||n.name)}}</p>
       <button type="button" class="wf-btn small" @click="$emit('select',n.id)">{{n.name}}<ArrowRight/></button>
     </div>
   </section>
   <section v-if="summary.length" class="report-block" :class="{accepted:allSummariesVerified}">
     <div v-for="n of summary" :key="n.id">
       <div class="result">
         <h4><Check v-if="reviewStates.get(n.id)" class="wf-icon"/>{{reviewStates.get(n.id)?'验收摘要':completed?'执行摘要':'最近提交'}}</h4>
         <button type="button" class="jump" @click="$emit('select',n.id)">{{n.name}}<ArrowRight/></button>
         <small v-if="state(n).round">第 {{state(n).round}} 轮</small>
         <small v-else-if="state(n).attempt>1">第 {{state(n).attempt}} 次执行</small>
         <small v-if="!completed">{{stateText(state(n))}}</small>
         <small v-else-if="reviewLabel(n)">{{reviewLabel(n)}}</small>
       </div>
       <p>{{expanded.has(n.id)?state(n).receipt.summary:excerpt(state(n).receipt.summary,120)}}
         <button v-if="state(n).receipt.summary.length>120" class="jump" type="button" :aria-expanded="expanded.has(n.id)"
           @click="expanded.has(n.id)?expanded.delete(n.id):expanded.add(n.id)">{{expanded.has(n.id)?'收起':'查看完整结论'}}</button>
       </p>
     </div>
   </section>

   <div class="columns">
    <div class="facts">
     <section v-if="decisions.length">
       <h4>签批与沿用</h4>
       <ul>
        <li v-for="(d,index) in decisions" :key="index" class="decision">
         <div><b>{{d.action}}</b><span>{{d.names.join('、')}}</span><small v-if="d.record.at">{{dateOf(d.record.at)}}</small></div>
         <details v-if="d.record.note?.length>100" class="decision-detail"><summary>{{excerpt(d.record.note)}} · 展开意见</summary><p class="wf-prose">{{d.record.note}}</p></details>
         <p v-else-if="d.record.note">{{d.record.note}}</p>
         <small v-if="d.record.minutes">附纪要 · {{d.record.minutes.name}}</small>
        </li>
       </ul>
     </section>
     <section v-if="projects.length">
       <h4>系统与分支</h4>
       <ul class="projects">
        <li v-for="(g,index) in projects" :key="index">
          <b>{{g.systemId}}</b>
          <code>{{g.branch||'未记录分支'}}</code>
          <span :class="{warn:g.dirty}">{{g.before?'启动时':''}}{{g.dirty===true?'有未提交改动':g.dirty===false?'工作区干净':g.unavailable?'仓库不可读':'无状态记录'}}</span>
        </li>
       </ul>
       <small v-if="uncommitted" class="git-note">提交号仅标记版本基线，不包含工作区的未提交改动。</small>
     </section>
    </div>
    <section ref="directory" class="report-files" tabindex="-1" aria-label="本次产物">
      <h4>本次产物 <small>{{current.length}}</small></h4>
      <p v-if="!current.length" class="hint">本次还没有可阅读的文件。</p>
      <ul>
       <li v-for="f in current" :key="f.key" class="report-file-actions">
        <button type="button" class="file" @click="$emit('output',f.key)">
          <Document class="wf-icon"/>
          <span><b>{{f.name}}</b><small>{{f.node.name}}<template v-if="f.attempt.phase"> · {{phases[f.attempt.phase]}}</template><template v-if="f.group==='confirmed'&&f.state.reuse"> · {{f.label}}</template><template v-else-if="f.attempt.round>1"> · 第 {{f.attempt.round}} 轮</template></small></span>
          <small v-if="issue?.nodeId===f.node.id" class="warn">待核实</small>
          <small v-else-if="f.group!=='confirmed'" class="wf-pill" :data-tone="groups[f.group].tone">{{f.label}}</small>
          <ArrowRight class="wf-icon"/>
        </button>
        <DocumentOpenLink :item="f" compact/>
       </li>
      </ul>
    </section>
   </div>

   <details v-if="history.length" class="report-fold report-history">
    <summary>历史执行与重试记录 · {{history.length}} 条</summary>
    <div v-for="h in history" :key="h.node.id+':'+h.past.attempt" class="past">
      <div class="wf-row">
        <b>{{h.node.name}}</b><span>第 {{h.past.attempt}} 次执行</span>
        <small v-if="h.past.round">第 {{h.past.round}} 轮</small>
        <small v-if="h.past.phase">{{phases[h.past.phase]}}</small>
        <span>{{h.result}}</span>
        <small v-if="h.past.at">{{dateOf(h.past.at)}}</small>
      </div>
      <p>{{excerpt(h.note,250)}}</p>
      <p v-if="h.feedback&&h.feedback!==h.note">{{h.result==='提问'?'答复':'后续意见'}} · {{excerpt(h.feedback,200)}}</p>
      <div v-for="f in h.artifacts" :key="f.key" class="wf-row"><button type="button" class="jump" @click="$emit('output',f.key)"><Document/>{{f.name}}<ArrowRight/></button><DocumentOpenLink :item="f" compact/></div>
    </div>
   </details>
   <details class="report-fold">
    <summary>需求与执行要求</summary>
    <p class="wf-prose">{{run.inputs?.requirement||'见本次需求资料'}}</p>
    <p v-if="run.inputs?.instructions" class="wf-prose">{{run.inputs.instructions}}</p>
   </details>
   <details class="report-fold technical">
    <summary>版本基线与文件校验值</summary>
    <dl>
     <dt>实例</dt><dd><code>{{run.id}}</code></dd>
     <template v-if="run.template.digest"><dt>锁定模板</dt><dd><code>{{run.template.digest}}</code></dd></template>
     <template v-for="(g,index) of projects" :key="index">
      <template v-if="g.commit||g.changes?.length">
        <dt>{{g.systemId}} · 基线</dt>
        <dd>
          <code>{{g.commit||'未记录'}}</code>
          <pre v-if="g.changes?.length">{{g.changes.join('\n')}}</pre>
          <small v-if="g.changes?.length>=100">改动较多，记录可能不完整。</small>
        </dd>
      </template>
     </template>
     <template v-for="f in current" :key="f.key">
       <dt>{{f.name}}</dt><dd><code>{{f.file.digest}}</code></dd>
     </template>
    </dl>
   </details>
 </article>
</template>
<style scoped>
.run-report{font-size:13px;line-height:1.62;min-width:0}
.report-heading,.report-meta,.result,.decision>div,.report-row,.file,.jump,h4{display:flex;gap:9px;align-items:center}
.report-heading{justify-content:space-between;align-items:baseline}
.report-heading h3{font-size:18px;line-height:1.55;min-width:0}
.report-heading .wf-pill{flex:none}
.report-meta{flex-wrap:wrap;gap:4px 12px;margin-top:5px;color:var(--wf-muted);font-size:12px}
.report-meta time{margin-left:auto}
.report-block{display:grid;gap:9px;margin-top:14px;padding:13px 16px;background:var(--wf-sky);border-radius:var(--bh-radius-sm)}
.report-block h4{color:var(--wf-accent)}
.report-block.accepted{background:var(--wf-good)}
.report-block.accepted h4{color:var(--bh-success)}
.report-block.needs{background:var(--wf-warn)}
.report-block.needs h4,.warn{color:var(--bh-warning)}
.report-block h4{gap:5px}
.report-block h4 .wf-icon{stroke:currentColor;stroke-width:36}
.report-row p{flex:1;min-width:0}
.report-row button{max-width:45%;white-space:normal}
.result{flex-wrap:wrap;gap:5px 12px;margin-bottom:5px}
.jump,.file{color:var(--wf-accent);padding:0;background:none;border:0;text-align:left;max-width:100%}
.jump{display:inline-flex;gap:4px;font-size:13px}
.jump.shortcut{font-size:12px;gap:1px}
.jump svg,.file svg:last-child{width:13px;height:13px;flex:none}
.jump:hover{text-decoration:underline}
.columns{display:grid;grid-template-columns:minmax(0,1.28fr) minmax(0,1fr);gap:26px;padding:20px 0}
.facts{display:grid;align-content:start;gap:18px}
.facts:empty{display:none}
.columns:has(.facts:empty){grid-template-columns:minmax(0,1fr)}
.columns h4{font-size:14px;margin-bottom:6px}
ul{list-style:none;margin:0;padding:0}
li+li{border-top:1px solid var(--bh-line)}
.decision{padding:7px 0}
.decision>div{flex-wrap:wrap;gap:3px 9px}
.decision>div span{min-width:0}
.decision small{margin-left:auto;white-space:nowrap}
.decision p,.hint,.past p{font-size:13px;color:var(--wf-muted);margin-top:3px}
.decision p{overflow-wrap:anywhere}
.projects li{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr) auto;align-items:center;gap:10px;padding:7px 0}
.projects span{font-size:12px}
.projects code{color:var(--wf-muted)}
.git-note{display:block;margin-top:5px}
.report-files{padding-left:22px;border-left:1px solid var(--bh-line)}
.report-file-actions{display:flex;gap:4px;align-items:center}.report-file-actions>.file{flex:1;min-width:0}
.file{gap:11px;width:100%;padding:9px 6px;border-radius:var(--bh-radius-sm);overflow-wrap:anywhere}
.file:hover{background:var(--wf-sky)}
.file>span{flex:1;min-width:0}
.file span small{display:block;margin-top:1px}
.file svg:first-child{width:18px;height:18px}
.file svg:last-child{color:var(--wf-muted)}
.report-fold{border-top:1px solid var(--bh-line)}
.report-fold>summary{padding:11px 0;font-weight:600;color:var(--wf-muted)}
.report-fold>summary:hover,.report-fold[open]>summary{color:var(--wf-accent)}
.report-fold:last-child summary{padding-bottom:0}
.report-fold p.wf-prose,.past{margin-bottom:12px}
.past .jump{margin-top:5px;margin-right:10px}
dl{display:grid;grid-template-columns:minmax(130px,1fr) minmax(0,3fr);gap:8px 15px}
dd{margin:0;color:var(--wf-muted);min-width:0}
pre{white-space:pre-wrap;margin:5px 0}
.columns{gap:16px;align-items:start}
.facts{display:grid;gap:16px;min-width:0}
.facts>section,.columns .report-files{border:1px solid var(--bh-line);padding:16px;margin:0;border-radius:12px;background:var(--bh-card);min-width:0}
.columns h4{padding-bottom:12px;border-bottom:1px solid var(--bh-line);font-size:15px}
.decision{padding:13px 0}
.decision b{font-size:12px;padding:3px 7px;background:var(--wf-sky);color:var(--wf-accent);border-radius:5px}
.decision-detail{font-size:13px;line-height:1.75;margin-top:8px;color:var(--wf-muted)}
.decision-detail summary{cursor:pointer}
.decision-detail[open] summary{font-size:0}
.decision-detail[open] summary:after{content:'收起意见';font-size:13px;color:var(--wf-accent)}
.report-fold{padding:4px 0}
@media(max-width:830px){
 .columns{grid-template-columns:minmax(0,1fr);gap:13px;padding:15px 0}
 .report-files{border-left:none;border-top:1px solid var(--bh-line);padding:14px 0 0}
 .report-heading h3{font-size:16px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
 .report-meta time{margin:0}
 .report-block{padding:12px}
 .report-row{flex-direction:column;align-items:flex-start;gap:4px}
 .report-row button{max-width:100%}
 .projects li{grid-template-columns:minmax(0,1fr) auto;gap:0 8px}
 .projects code{grid-column:1;grid-row:2}
 .projects span{grid-column:2;grid-row:1/3}
 .decision>div small{margin:0}
 dl{grid-template-columns:minmax(0,1fr);gap:3px}
 dd{margin-bottom:8px}
}
</style>
