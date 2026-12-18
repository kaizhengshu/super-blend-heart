import test from 'node:test'
import assert from 'node:assert/strict'
import {createSSRApp,h} from 'vue'
import {renderToString} from 'vue/server-renderer'
import {openUiQaEnabled,readWorkflowCard} from '../src/features/personal/workflowReadCard.js'
import {Renderer,workflowCardLibrary,workflowCardSource} from '../src/features/personal/workflowOpenUiRuntime.js'
const id='wf-'+'a'.repeat(32)
test('activation requires both a deliberate QA build and an exact QA URL flag',()=>{
 assert.equal(openUiQaEnabled('1','qa'),true)
 assert.equal(openUiQaEnabled('1',undefined),false)
 assert.equal(openUiQaEnabled(undefined,'qa'),false)
 assert.equal(openUiQaEnabled('1',['qa','qa']),false)
})
test('projection refuses mismatched or unknown runs and counts only published handoffs on completed nodes',()=>{
 const run={id,status:'review',inputs:{title:'真实流程',requirement:'Do not expose this'},nodes:{
   a:{status:'done',publishedArtifacts:[{name:'a'}]},b:{status:'running',publishedArtifacts:[{name:'b'}]},
   c:{status:'skipped'},d:{status:'review'},
 }}
 assert.deepEqual(readWorkflowCard(id,{run}),{id,title:'真实流程',status:'待确认',total:4,done:2,evidence:1})
 assert.equal(readWorkflowCard(id,{run:{...run,status:'unrecognized'}}),null)
 assert.equal(readWorkflowCard(id,{run:{...run,id:'wf-'+'b'.repeat(32)}}),null)
})
test('official Vue OpenUI renderer runs fixed grammar; hostile strings are plain Vue text only',async()=>{
 const content='WorkflowStatus(<img src=x onerror=alert(1)>)'
 const library=workflowCardLibrary(()=>h('strong',content))
 const html=await renderToString(createSSRApp({render:()=>h(Renderer,{library,response:workflowCardSource,isStreaming:false})}))
 assert.match(html,/WorkflowStatus\(&lt;img /)
 assert.doesNotMatch(html,/<img/)
 assert.equal(workflowCardSource,'root = WorkflowStatus()')
})
