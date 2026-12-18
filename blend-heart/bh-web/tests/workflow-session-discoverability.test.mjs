import test from 'node:test'
import assert from 'node:assert/strict'
import {sessionLocator,sessionIdentityQuery} from '../src/workflows/run/sessionIdentity.js'
import {createServer} from 'vite'
import {renderToString} from 'vue/server-renderer'
import {createSSRApp,h} from 'vue'
import {createRouter,createMemoryHistory} from 'vue-router'
import {fileURLToPath} from 'node:url'
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const verifiedAt='2026-12-01T08:00:00.000Z'
const native={id:'ses_current',verifiedAt,title:'BH 行李验收 · 第 2 次'}
const previous={id:'ses_old',verifiedAt,title:'BH 行李验收 · 第 1 次'}

test('uses exact current native title, scoped to matching session ID; never promotes an invented name',()=>{
 const execution={sessionId:native.id,sessionIdentity:native,sessionTitle:'invented label'}
 assert.deepEqual(sessionLocator(execution,previous),{...native,live:false})
 assert.deepEqual(sessionLocator(execution,{...native,title:'更名后标题'}),{...native,title:'更名后标题',live:true})
 assert.deepEqual(sessionLocator({sessionId:native.id,sessionIdentity:previous}),{
   id:native.id,title:null,verifiedAt:null,live:false,
 })
 assert.equal(sessionLocator({sessionId:'untrusted/path',sessionIdentity:native}),null)
 assert.deepEqual(sessionIdentityQuery(5),{identity:'1',attempt:5})
 assert.deepEqual(sessionIdentityQuery(undefined),{identity:'1'})
})

test('task and history show the native name but keep Session ID and extra details hidden',async()=>{
 const root=fileURLToPath(new URL('../',import.meta.url))
 const cacheDir=await mkdtemp(join(tmpdir(),'bh-session-ui-vite-'))
 const vite=await createServer({root,cacheDir,optimizeDeps:{noDiscovery:true,include:[]},
  server:{middlewareMode:true,hmr:false},appType:'custom'})
 try{
   const {default:NodeTask}=await vite.ssrLoadModule('/src/workflows/run/NodeTask.vue')
   const {default:NodeHistory}=await vite.ssrLoadModule('/src/workflows/run/NodeHistory.vue')
   const node={id:'qa',name:'验收',kind:'prompt'}
   const execution=item=>({sessionId:item.id,sessionIdentity:item})
   const state={attempt:2,status:'done',execution:execution(native),history:[
     {attempt:1,status:'failed',at:verifiedAt,execution:execution(previous)}
   ]}
   const run={id:'flow',revision:4,template:{steps:[{nodes:[node]}]},nodes:{qa:state},inputs:{systemIds:[]}}
   async function render(Component,nextState){
     const router=createRouter({history:createMemoryHistory(),routes:[{path:'/',component:{render:()=>null}}]})
     const app=createSSRApp({render:()=>h(Component,{run,node,state:nextState,actions:[]})}).use(router)
     await router.push('/')
     await router.isReady()
     return renderToString(app)
   }
   const current=await render(NodeTask,state)
   assert.match(current,/复制会话名/)
   assert.match(current,/更多会话操作/)
   assert.match(current,/BH 行李验收 · 第 2 次/)
   assert.doesNotMatch(current,/复制 Session ID|OpenCode 会话定位|ses_current/)
   const history=await render(NodeHistory,state)
   assert.equal((history.match(/aria-label="复制会话名"/g)||[]).length,2)
   assert.match(history,/BH 行李验收 · 第 1 次/)
   assert.doesNotMatch(history,/复制 Session ID|ses_old/)
   const absent=await render(NodeTask,{attempt:0,status:'pending',history:[]})
   assert.doesNotMatch(absent,/复制会话名|更多会话操作/)
 }finally{await vite.close();await rm(cacheDir,{recursive:true,force:true})}
})
