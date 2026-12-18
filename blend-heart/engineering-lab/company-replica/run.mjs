import assert from 'node:assert/strict'
import {parseArgs} from 'node:util'
import {randomBytes} from 'node:crypto'
import {resolve,join} from 'node:path'
import {cp,mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'
import {installConsole,startConsole} from '../../agentic-workflow/tests/helpers/isolated-console.mjs'
import {startCompanyReplica} from './platforms.mjs'
import {initiate,prepareCompanyTemplate,replay,startWorkflowControl} from './workflow.mjs'
import {getScenario} from './scenarios.mjs'

const {values}=parseArgs({options:{runtime:{type:'string'},scenario:{type:'string'},prepare:{type:'boolean'},replay:{type:'boolean'},probe:{type:'boolean'},'probe-stale':{type:'boolean'},'probe-restart':{type:'boolean'},hold:{type:'boolean'},web:{type:'boolean'}}})
const scenario=getScenario(values.scenario||'mall')
assert.ok(!values.prepare||!values.replay,'--prepare 和 --replay 不能同时使用')
assert.ok(values.runtime,'--runtime <隔离目录> 必填')
assert.ok((!values.probe||values.replay)&&(!values['probe-stale']||values.replay||values.prepare),'--probe 仅用于自动验收；--probe-stale 也支持浏览器验收准备模式')
assert.ok(!values['probe-restart']||(values.replay&&!values.probe),'--probe-restart 需配合 --replay，不可与提前签署探针混用')
const dir=resolve(values.runtime);await mkdir(dir,{recursive:true})
const root=await mkdtemp(join(dir,'company-replica-'))
const operator=randomBytes(24).toString('hex'),serviceToken=randomBytes(32).toString('hex')
const keep=['PATH','Path','PATHEXT','SYSTEMROOT','WINDIR','TEMP','TMP','TMPDIR','LANG','TZ']
const clean=Object.fromEntries(Object.keys(process.env).filter(k=>!keep.includes(k)).map(k=>[k,undefined]))
let platform,control,bh,ticking=false
const stopped=new Promise(resolve=>{process.once('SIGINT',resolve);process.once('SIGTERM',resolve)})
try{
  const isolated=installConsole(root,{web:values.web})
  const entry=join(isolated.root,'tools/bh-console-api/index.mjs')
  const source=await readFile(entry,'utf8')
  assert.ok(source.includes('server.listen(PORT, async'))
  await writeFile(entry,source.replace('server.listen(PORT, async','server.listen(PORT, "127.0.0.1", async'))
  await cp(new URL('../projects/',import.meta.url),join(root,'projects'),{recursive:true})
  platform=await startCompanyReplica({root,operator,serviceToken,scenario})
  control=await startWorkflowControl({replica:platform,serviceToken,root,probeStale:values['probe-stale'],scenario})
  const startBh=()=>startConsole({...isolated,env:{...clean,SUPERAGENT_ENABLED:'1',BH_BATCH_STUB:'1',HOME:isolated.home,
    USERPROFILE:isolated.home,BH_CONFIG_HOME:isolated.home,BLEND_HEART_USER_CONFIG:isolated.home,
    BH_ISOLATED_DEV:'1',BH_WORKFLOW_PUBLISH:'0',BH_WORKFLOW_OUTPUT:join(root,'output'),
    BH_LAB_COMPANY_REPLICA:'1',BH_LAB_CONTROL_URL:control.url,BH_LAB_CONTROL_TOKEN:serviceToken}})
  bh=await startBh()
  const restartBackend=values['probe-restart']?async()=>{await bh.stop();bh=await startBh();return bh}:undefined
  await bh.http('/api/v1/config/systems/import/preview',{sourcePath:join(root,'projects')})
  const imported=await bh.http('/api/v1/config/systems/import',{sourcePath:join(root,'projects'),selections:[{id:scenario.systemId,folderName:scenario.systemId}]})
  assert.equal(imported.added[0]?.id,scenario.systemId)
  const prepared=values.prepare?await prepareCompanyTemplate(bh,scenario):null
  const initial=prepared?null:await initiate(bh,scenario)
  const links={bh:bh.url+(initial?'/flows/instances/'+initial.id:'/flows/templates'),
    release:platform.release+'/?operator='+operator,qa:platform.qa+'/?operator='+operator,log:platform.log+'/?operator='+operator}
  const access={runId:initial?.id??null,templateId:prepared?.id??null,scenario:scenario.id,links}
  await writeFile(join(root,'local-access.json'),JSON.stringify(access,null,2)+'\n',{mode:0o600})
  // These links are operator credentials: local runtime only, not included in acceptance artifacts.
  console.log('COMPANY_REPLICA_STARTED',JSON.stringify({runId:initial?.id??null,templateId:prepared?.id??null,scenario:scenario.id,ports:[new URL(bh.url).port,...['release','qa','log'].map(k=>new URL(platform[k]).port)],runtime:root}))
  if(values.replay)console.log('COMPANY_REPLICA_VERIFIED',JSON.stringify(await replay({backend:bh,replica:platform,token:serviceToken,operator,initial,root,probe:values.probe,probeStale:values['probe-stale'],restartBackend,scenario})))
  if(!values.replay||values.hold){
    console.log('仅在本机打开，操作入口写在运行目录 local-access.json。Ctrl+C 停止。')
    if(!values.replay){
      ticking=true
      const pump=(async()=>{
        while(ticking){
          try{
            if(initial)await bh.api('/runs/'+initial.id+'/tick',{})
            else for(const run of (await bh.api('/runs')).runs.filter(r=>r.template.id===prepared.id&&!['done','stopped'].includes(r.status)))
              await bh.api('/runs/'+run.id+'/tick',{})
          }catch(e){console.error('调度检查失败：'+e.message)}
          await delay(900)
        }
      })()
      await stopped;ticking=false;await pump
    }else await stopped
  }
}catch(e){
  console.error(e.stack,bh?.log())
  process.exitCode=1
}finally{ticking=false;await bh?.stop();await control?.close();await platform?.close()}
