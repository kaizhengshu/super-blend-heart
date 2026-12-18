import test from 'node:test'
import assert from 'node:assert/strict'
import {appendFileSync,readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {isolatedConsole} from './helpers/isolated-console.mjs'
import {createWorkflow} from '../workflow/index.mjs'
import {pinRunSkill,assertRunSkillPins} from '../../.opencode/lib/bh-node-skill-pin-lib.js'
import {resolveSessionSkillLoad,sessionSkillCatalog} from '../../.opencode/lib/bh-session-skills-lib.js'
import {persistBatchRoutedSession} from '../../.opencode/lib/bh-batch-session-bootstrap-lib.js'

const skill='skills/global/bh-workflow'
const fixture={name:'实例技能演练',steps:[
  {nodes:[{id:'gate',kind:'human',name:'先确认'}]},
  {nodes:[{id:'target',kind:'prompt',name:'绘图',prompt:'只画简单示意图',expected:'图.md'}]}
]}
const request=async (api,template)=>{
  const {template:saved}=await api('/templates',{template})
  const start={source:'personal',templateId:saved.id,digest:saved.digest,inputs:{requirement:'用隔离示意图验收范围'}}
  const {token}=await api('/preview',start)
  const {run}=await api('/runs',{...start,token,requestKey:'v4-skill-probe'})
  return {run,saved,path:'/runs/'+run.id}
}

test('real console API approves only preflighted installed Skill at unchanged revision and bytes',async t=>{
  const env=await isolatedConsole(t)
  const {run,saved,path}=await request(env.api,fixture)
  const patch={skillPaths:[skill]}
  const preview=(value=patch,revision=run.revision,status=200)=>env.api(path+'/impact',{nodeId:'target',patch:value,revision},status)
  const command=(data,status=200)=>env.api(path+'/commands',{type:'change',nodeId:'target',revision:run.revision,patch,...data},status)
  const p=await preview()
  assert.deepEqual(p.affected,['target'])
  assert.match(p.skillToken,/^[a-f0-9]{64}$/)
  await command({},409)
  await preview({skillPaths:['skills/../missing']},run.revision,422)
  await preview({skillPaths:['skills/global/not-real']},run.revision,422)
  await preview({skillPaths:[skill,skill]},run.revision,422)
  const origin=await env.api(path)
  const selectedPath=join(env.root,skill,'SKILL.md')
  appendFileSync(selectedPath,'\nChanged after impact preview.\n')
  await command({skillToken:p.skillToken},409)
  const after=await env.api(path)
  assert.equal(after.run.revision,origin.run.revision)
  const p2=await preview()
  assert.notEqual(p2.skillToken,p.skillToken)
  const modified=(await command({skillToken:p2.skillToken})).run
  const target=modified.template.steps[1].nodes[0]
  assert.deepEqual(target.skillPaths,[skill])
  assert.deepEqual(target.skillPins,[pinRunSkill(env.root,skill)])
  assert.equal(modified.nodes.target.attempt,0)
  assert.equal(modified.origin.digest,saved.digest)
  assert.equal((await env.api('/catalog')).templates.find(x=>x.id===saved.id).steps[1].nodes[0].skillPaths,undefined)
  const remove={skillPaths:[]}
  const removal=await preview(remove,modified.revision)
  const removed=(await command({patch:remove,revision:modified.revision,skillToken:removal.skillToken})).run
  assert.deepEqual(removed.template.steps[1].nodes[0].skillPaths,[])
  assert.equal(removed.template.steps[1].nodes[0].skillPins,undefined)
})

test('cannot change an executing node; a completed attempt is retained and a modified node starts with no inherited session',async t=>{
  const root=mkdtempSync(join(tmpdir(),'bh-runtime-skill-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,skill),{recursive:true})
  writeFileSync(join(root,skill,'SKILL.md'),'First version')
  const started=[],complete=new Map()
  const app=createWorkflow({state:join(root,'state'),personal:join(root,'personal'),adapter:{
    resolveRunSkillPins:ids=>ids.map(id=>pinRunSkill(root,id)),
    start({node,binding,state}){
      const row={jobId:'job-'+binding.key,runId:'exec-'+(started.length+1),sessionId:'ses_'+(started.length+1)}
      started.push({node:structuredClone(node),inherited:state.execution,binding,row})
      return row
    },
    inspect({execution}){return complete.get(execution.runId)||{status:'running'}}
  }})
  const api=(path,body)=>app.request(body?'POST':'GET',path,body)
  const template={name:'受控已执行节点',steps:[
    {nodes:[{id:'target',kind:'prompt',name:'绘图',prompt:'只画示意',expected:'图.md'}]},
    {nodes:[{id:'stop',kind:'human',name:'最后审核'}]}
  ]}
  let {run,path}=await request(api,template)
  const preview=()=>api(path+'/impact',{nodeId:'target',patch:{skillPaths:[skill]},revision:run.revision})
  assert.equal(started.length,1)
  await assert.rejects(preview(),/正在执行/)
  const first=started[0]
  complete.set(first.row.runId,{...first.row,status:'complete',report:{bindingKey:first.binding.key,
    outcome:'pass',completed:true,summary:'首版',documents:[{name:'图.md',content:'首版流程图'}]}})
  ;({run}=await api(path+'/tick',{}))
  assert.equal(run.nodes.target.status,'done')
  const {skillToken}=await preview()
  ;({run}=await api(path+'/commands',{type:'change',nodeId:'target',revision:run.revision,
    patch:{skillPaths:[skill]},skillToken,note:'本次追加图表能力'}))
  assert.equal(started.length,2)
  assert.equal(started[1].inherited?.sessionId,undefined)
  assert.notEqual(started[1].binding.inputDigest,first.binding.inputDigest)
  assert.equal(run.nodes.target.history[0].receipt.outcome,'pass')
  assert.equal(run.nodes.target.history[0].execution.sessionId,'ses_1')
  assert.deepEqual(started[1].node.skillPins,[pinRunSkill(root,skill)])
})

test('session metadata stores only own override, detects changed SKILL.md before the tool reads it',async t=>{
  const root=mkdtempSync(join(tmpdir(),'bh-skill-pin-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  mkdirSync(join(root,skill),{recursive:true})
  const filename=join(root,skill,'SKILL.md')
  writeFileSync(filename,'First version')
  const pins=[pinRunSkill(root,skill)]
  persistBatchRoutedSession(root,'ses_scoped',{agent:'build',skillPaths:[skill],skillPins:pins})
  persistBatchRoutedSession(root,'ses_neighbor',{agent:'build'})
  const actual=JSON.parse(readFileSync(join(root,'.opencode/bh-welcome-session.json'),'utf8'))
  assert.deepEqual(actual.sessions.ses_scoped.skill_pins,pins)
  assert.equal(actual.sessions.ses_neighbor.skill_pins,undefined)
  assert.doesNotThrow(()=>assertRunSkillPins(root,pins))
  const load=await resolveSessionSkillLoad(root,'ses_scoped')
  assert.equal(sessionSkillCatalog(load).get('bh-workflow').body,'First version')
  appendFileSync(filename,'\nChanged')
  assert.throws(()=>assertRunSkillPins(root,pins),/版本已变化/)
  await assert.rejects(resolveSessionSkillLoad(root,'ses_scoped'),/版本已变化/)
  await assert.doesNotReject(resolveSessionSkillLoad(root,'ses_neighbor'))
})
