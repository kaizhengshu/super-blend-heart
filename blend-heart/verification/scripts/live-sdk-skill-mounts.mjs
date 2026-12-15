/** Explicit integration acceptance against the running managed host, real scheduler and SDK. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createOpencodeClient} from '../../.opencode/node_modules/@opencode-ai/sdk/dist/v2/client.js';
import {resolveTopicContext} from '../../.opencode/lib/bh-batch-topic-lib.js';
import {loadPackOutputs} from '../../.opencode/lib/bh-topic-contract-lib.js';
const root=fs.realpathSync.native(path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'));
const consoleUrl=process.env.BH_CONSOLE_URL || 'http://127.0.0.1:8787';
async function api(route,method='GET',body){
 const r=await fetch(consoleUrl+'/api/v1'+route,{method,headers:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(35000)});
 const result=await r.json();assert.ok(r.ok,route+': '+JSON.stringify(result));return result;
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const health=await api('/health');assert.ok(health.opencode?.ok&&health.opencode.managed);assert.equal(health.batch.runningRuns,0);
console.log('HOST',root,health.opencode.url);
const client=createOpencodeClient({baseUrl:health.opencode.url,directory:root,throwOnError:true});
const statuses=(await client.session.status({directory:root})).data;
assert.ok(!Object.values(statuses).some(s=>['busy','retry'].includes(s.type)),'Refuse to refresh busy host');
const before=await api('/config/skill-mounts');assert.equal(before.error,null);
const fixtureBase=path.resolve(root,'../test-blend-heart/fixtures');fs.mkdirSync(fixtureBase,{recursive:true});
const fixture=fs.mkdtempSync(path.join(fixtureBase,'sdk-skill-mount-'));
const names={common:'bh-probe-common',pack:'bh-probe-pack-common',sp:'bh-probe-superpowers',matt:'bh-probe-matt',prompt:'bh-probe-prompt'};
for(const name of Object.values(names)){
 const folder=path.join(fixture,name);fs.mkdirSync(folder);fs.writeFileSync(path.join(folder,'SKILL.md'),`---\nname: ${name}\ndescription: Read-only skill mount acceptance marker\n---\nThis skill is a diagnostic marker. Return MARKER ${name}. Do not run commands or change files.\n`);
}
const rel=key=>path.relative(root,path.join(fixture,names[key])).replaceAll('\\','/');
const saved={...before.user,packs:before.packs};
const additions={common_skills:[...before.user.common_skills,path.join(fixture,names.common)],pack_common_skills:[...before.user.pack_common_skills,rel('pack')],packs:{...before.packs,superpowers:[...(before.packs.superpowers||[]),rel('sp')],mattpocock:[...(before.packs.mattpocock||[]),rel('matt')]}};
const jobs=[], sessions=new Set(), evidence=[];let applied=false;
function prompt(own,custom,foreign){return `只做技能挂载只读验收，不执行技能正文的工作流，不运行命令、不修改文件、不调用通知。必须依次真实调用 skill：1.不传name列出目录；2.name=${own}；3.name=${custom}；4.name=${foreign}（故意的负向隔离测试，必须实际调用并记录工具拒绝）。拒绝符合预期，不是任务失败。然后直接返回 {"batch_completion":{"completed":true,"summary":"skill mount checks done","artifacts":[],"blocked_reason":null,"open_question":null}}。不要推进业务任务。`;}
async function messages(sid){return (await client.session.messages({sessionID:sid,directory:root})).data;}
function check(ms,expected){
 const calls=ms.flatMap(m=>m.parts||[]).filter(p=>p.type==='tool'&&p.tool==='skill');
 const list=calls.find(p=>!p.state.input?.name&&p.state.status==='completed');assert.ok(list,'real skill list missing');
 for(const name of expected.yes)assert.ok(list.state.output.includes(name),'catalog missing '+name);
 for(const name of expected.no)assert.ok(!list.state.output.includes(name),'catalog leaked '+name);
 for(const name of expected.load)assert.ok(calls.some(p=>p.state.input?.name===name&&p.state.status==='completed'),'load missing '+name);
 assert.ok(calls.some(p=>p.state.input?.name===expected.deny&&p.state.status==='error'&&/not available/.test(p.state.error||'')),'cross-Pack rejection missing');
 return calls.map(p=>({input:p.state.input,status:p.state.status,error:p.state.error,source:p.state.output?.match(/Base directory[^\n]*/)?.[0]}));
}
async function waitRun(job,excluded=[]){
 for(let i=0;i<150;i++){
  const view=await api('/batch/runs?jobId='+job.id+'&limit=10');
  const brief=view.runs?.find(r=>!excluded.includes(r.id)&&r.status!=='skipped');
  if(brief){const {run}=await api('/batch/runs/'+brief.id);if(run.sessionId)sessions.add(run.sessionId);
   if(!['running','queued','pending'].includes(run.status)){assert.equal(run.status,'success',JSON.stringify({id:run.id,status:run.status,error:run.error,summary:run.summary}));return run;}}
  if(i%15===0)console.log('WAIT',job.id,i*2,'seconds');await sleep(2000);
 }throw Error('Timed out waiting for '+job.id);
}
try {
 await api('/config/skill-mounts','PATCH',additions);applied=true;
 await client.instance.dispose({directory:root});
 await api('/health');
 await client.app.agents({directory:root});
 const native=(await client.app.skills({directory:root})).data;
 assert.ok(!native.some(s=>/[\\/]\.config[\\/]opencode[\\/]skills[\\/]|[\\/]\.agents[\\/]skills[\\/]/i.test(s.location)),'native user directory leaked');
 assert.ok(!native.some(s=>s.name===names.sp||s.name===names.matt));
 console.log('PASS SDK app.skills',native.map(s=>({name:s.name,location:s.location})));
 const cases=[
  {label:'scheduled-superpowers',kind:'workflow',packId:'superpowers',own:'using-superpowers',custom:names.sp,foreign:'ask-matt',yes:[names.common,names.pack,names.sp,'using-superpowers'],no:[names.matt,names.prompt,'ask-matt']},
  {label:'scheduled-mattpocock',kind:'workflow',packId:'mattpocock',own:'ask-matt',custom:names.matt,foreign:'using-superpowers',yes:[names.common,names.pack,names.matt,'ask-matt'],no:[names.sp,names.prompt,'using-superpowers']},
  {label:'scheduled-prompt',kind:'prompt',agentId:'build',skillPaths:[rel('prompt')],own:names.prompt,custom:names.common,foreign:'using-superpowers',yes:[names.common,names.prompt],no:[names.pack,names.sp,names.matt,'ask-matt','using-superpowers']},
 ];
 for(const c of cases){
  const job=await api('/batch/jobs','POST',{name:'SDK skill acceptance '+c.label+' '+Date.now(),exec:'agent',kind:c.kind,...(c.packId?{packId:c.packId,continue:true}:{agentId:c.agentId,skillPaths:c.skillPaths}),systemIds:[],schedule:'* * * * *',runAt:new Date(Date.now()+4000).toISOString(),runOnce:true,enabled:true,scope:'user',managedBy:'user',type:'other',maxRetries:0,supervisor:{enabled:false},completionCheck:{idleConfirmMs:3000,maxAsks:1,closeJobOnSuccess:false},prompt:prompt(c.own,c.custom,c.foreign)});
  jobs.push(job);console.log('CREATED',c.label,job.id,job.topicId);
  const run=await waitRun(job);assert.equal(run.trigger,'cron','must be actual timed scheduler dispatch');
  const ms=await messages(run.sessionId);const calls=check(ms,{...c,load:[c.own,c.custom],deny:c.foreign});
  evidence.push({label:c.label,jobId:job.id,runId:run.id,sessionId:run.sessionId,trigger:run.trigger,calls});console.log('PASS',JSON.stringify(evidence.at(-1)));
  const count=ms.length;
  await api('/batch/jobs/'+job.id,'PATCH',{enabled:true,runOnce:false,schedule:'0 0 1 1 *',sessionMode:'bind',sessionId:run.sessionId});
  await api('/batch/jobs/'+job.id+'/run','POST',{});
  const resumed=await waitRun(job,[run.id]);assert.equal(resumed.sessionId,run.sessionId,'resume must reuse same session');
  const resumedCalls=check((await messages(resumed.sessionId)).slice(count),{...c,load:[c.own,c.custom],deny:c.foreign});
  evidence.push({label:c.label+'-resume',jobId:job.id,runId:resumed.id,sessionId:resumed.sessionId,calls:resumedCalls});console.log('PASS',JSON.stringify(evidence.at(-1)));
 }
 console.log('PASS all SDK timed Pack/prompt and bound-session resume checks');
} finally {
 for(const job of jobs){
  await api('/batch/jobs/'+job.id,'PATCH',{enabled:false}).catch(console.error);
  const runs=await api('/batch/runs?jobId='+job.id+'&limit=10');
  for(const r of runs.runs||[])if(r.status==='running')await api('/batch/runs/'+r.id+'/cancel','POST',{}).catch(console.error);
  await api('/batch/jobs/'+job.id,'DELETE').catch(console.error);
  if(job.topicId){
   const ctx=resolveTopicContext(root,{topicId:job.topicId,packId:job.packId});
   const output=loadPackOutputs(root)[job.packId]?.outputAbs;
   if(ctx.ok){
    const target=fs.realpathSync.native(ctx.topicDir),base=fs.realpathSync.native(output);
    assert.equal(ctx.taskId,job.topicId);assert.equal(ctx.packId,job.packId);
    assert.ok(target.startsWith(base+path.sep)&&path.basename(target).startsWith('SDK-skill-acceptance-'));
    fs.rmSync(target,{recursive:true,force:true});
   }
  }
 }
 if(applied){
  const current=await api('/config/skill-mounts');
  assert.deepEqual({...current.user,packs:current.packs},additions,'Config changed concurrently: preserve it for manual cleanup');
  const clear=Object.fromEntries(Object.keys(additions.packs).map(id=>[id,[]]));
  await api('/config/skill-mounts','PATCH',{...saved,packs:{...clear,...saved.packs}});
  await client.instance.dispose({directory:root});
 }
 const stateFile=path.join(root,'.opencode/bh-welcome-session.json');
 const state=JSON.parse(fs.readFileSync(stateFile,'utf8'));for(const id of sessions)delete state.sessions[id];fs.writeFileSync(stateFile,JSON.stringify(state,null,2)+'\n');
 assert.ok(fixture.startsWith(fixtureBase+path.sep));fs.rmSync(fixture,{recursive:true,force:true});
 console.log('CLEANED diagnostic jobs, mount paths, session bindings and skill fixtures');
}
