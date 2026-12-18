// Integration harness. Only copy the product surface into a private console.
// Do not start the user's jobs or read their local project registrations.
import {cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {join,resolve,dirname,basename} from 'node:path'
import {fileURLToPath} from 'node:url'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {createServer} from 'node:net'
import {spawn} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'

const source=fileURLToPath(new URL('../../../',import.meta.url))
export function installConsole(dir,{web=false}={}){
  const root=join(dir,'blend-heart'),home=join(dir,'user')
  for(const name of ['.opencode/lib','.opencode/node_modules/yaml','.opencode/node_modules/jsonc-parser','.opencode/agents','bh-agent/personal','bh-agent/agents',
    'tools/bh-console-api','tools/bh-console-dev','tools/bh-batch-runner','tools/bh-base-update','tools/bh-token-meter',
    'tools/bh-doctor','tools/topic','agentic-workflow','packs','registry','skills','control/pack-load.yaml',
    'control/work-types.yaml','control/batch/platform-templates.yaml','control/batch/execution-standards.md',
    ...web?['bh-web/dist']:[]]){
    const path=join(source,name)
    if(existsSync(path))cpSync(path,join(root,name),{recursive:true,filter:f=>
      !['node_modules','.env','.git','reports','dialogues'].includes(basename(f))&&!/\.(log|pid|bak)$/.test(f)})
  }
  for(const name of [home,join(root,'control/batch'),join(root,'control/superagent')])mkdirSync(name,{recursive:true})
  writeFileSync(join(root,'control/batch/scheduler.yaml'),'globalMaxRunning: 3\ntickIntervalMs: 1500\n')
  return {root,home}
}
async function freePort(){
  const server=createServer()
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const port=server.address().port
  await new Promise(r=>server.close(r))
  return port
}
export async function startConsole({root,home,port,env={},args=[]}){
  const attempts=port==null?3:1
  for(let i=0;i<attempts;i++){
    try{return await startConsoleOnPort({root,home,port:port??await freePort(),env,args})}
    catch(error){if(error.code!=='EADDRINUSE'||i===attempts-1)throw error}
  }
}
async function startConsoleOnPort({root,home,port,env,args}){
  const url='http://127.0.0.1:'+port
  const child=spawn(process.execPath,[...args,'tools/bh-console-api/index.mjs','--port',String(port)],{
    cwd:root,windowsHide:true,env:{...process.env,BH_BATCH_STUB:'1',SUPERAGENT_ENABLED:'1',
    SUPERAGENT_STATE_DIR:join(root,'control/superagent'),BH_CONFIG_HOME:home,BLEND_HEART_USER_CONFIG:home,
    BH_WORKFLOW_OUTPUT:resolve(root,'../bh-output'),...env},stdio:['ignore','pipe','pipe']})
  let log='',stdout='',ownedListen=false,portConflict=false,spawnError
  child.on('error',error=>{spawnError=error})
  const closed=once(child,'close').catch(()=>{})
  for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{
    log=(log+chunk).slice(-5000)
    if(stream===child.stderr&&/Error: listen EADDRINUSE/.test(log))portConflict=true
    if(stream!==child.stdout)return
    stdout+=chunk
    const lines=stdout.split('\n')
    stdout=lines.pop().slice(-5000)
    if(lines.some(line=>line.trimEnd().endsWith('server listening on '+url)))ownedListen=true
  })
  const alive=()=>child.exitCode==null&&child.signalCode==null&&!spawnError
  const ownsPid=()=>{
    try{return readFileSync(join(root,'control/batch/console-api.pid'),'utf8').trim()===String(child.pid)}
    catch{return false}
  }
  const stop=async()=>{if(alive())child.kill();await closed}

  const http=async(path,body,status=200,headers={})=>{
    const res=await fetch(url+path,{method:body==null?'GET':'POST',headers:{'Content-Type':'application/json',...headers},
      ...(body!=null&&{body:JSON.stringify(body)}),signal:AbortSignal.timeout(30000)})
    const raw=await res.text()
    if(res.status!==status)throw Error(path+' HTTP '+res.status+' '+raw.slice(0,640)+'\n'+log.slice(-650))
    return raw?JSON.parse(raw):null
  }
  const api=(path,...args)=>http('/api/v1/workflows'+path,...args)
  for(let i=0;i<120&&alive();i++){
    if(ownedListen&&ownsPid())try{
      const ready=await fetch(url+'/api/v1/notifications/unread-count',{signal:AbortSignal.timeout(1200)})
      await ready.text()
      if(ready.ok&&alive()&&ownsPid())return {url,api,http,stop,log:()=>log}
    }catch{}
    await delay(60)
  }
  await stop()
  const failure=Error('隔离控制台启动失败 '+(spawnError?.message||log))
  if(portConflict)failure.code='EADDRINUSE'
  throw failure
}
export async function isolatedConsole(t,opts={}){
  const dir=mkdtempSync(join(tmpdir(),'bh-flow-integration-'))
  const install=installConsole(dir,opts)
  let instance
  t.after(async()=>{await instance?.stop();rmSync(dir,{force:true,recursive:true,maxRetries:4,retryDelay:150})})
  const reboot=async(extra={})=>{
    await instance?.stop()
    instance=await startConsole({...install,...opts,...extra})
    return instance
  }
  return {dir,...install,reboot,...await reboot()}
}
