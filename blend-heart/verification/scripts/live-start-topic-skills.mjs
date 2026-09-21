/** Drive the real start-topic questions and resume existing topics without editing their artifacts. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {listTopicsNewestFirst} from '../../.opencode/lib/bh-topic-contract-lib.js';
import {resolveSessionPack} from '../../.opencode/lib/bh-pack-mount-lib.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const health=await fetch('http://127.0.0.1:8787/api/v1/health').then(r=>r.json());
assert.ok(health.opencode?.ok && health.opencode.managed);
async function api(route,body){const r=await fetch(health.opencode.url+route+'?directory='+encodeURIComponent(root),{method:body?'POST':'GET',headers:{'content-type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});const t=await r.text();assert.ok(r.ok,route+': '+r.status);return t?JSON.parse(t):null;}
async function waitFor(fn){for(let i=0;i<45;i++){const result=await fn();if(result)return result;await new Promise(r=>setTimeout(r,1000));}throw Error('timeout');}
const topics=listTopicsNewestFirst(root,{limit:100});
const sessions=[];
const handoffFile=path.join(root,'.opencode/bh-session-load.json');
const oldHandoff=fs.existsSync(handoffFile)?fs.readFileSync(handoffFile):null;
let lastHandoff=null;
try{
 for(const pack of ['superpowers','mattpocock']){
  const topic=topics.find(t=>t.pack_id===pack);assert.ok(topic,'existing topic required: '+pack);
  const s=await api('/session',{title:'Start-topic skill regression '+pack,permission:[{permission:'question',pattern:'*',action:'allow'}]});sessions.push({id:s.id,pack});
  console.log('START',pack,s.id);
  await api('/session/'+s.id+'/prompt_async',{agent:'bh-welcome',parts:[{type:'text',text:'/bh-start-topic'}]});
  const q=await waitFor(async()=> (await api('/question')).find(q=>q.sessionID===s.id));
  // Exercise the supported task-id continuation answer; no new topic/artifact is created.
  await api('/question/'+q.id+'/reply',{answers:[[topic.task_id]]});
  await waitFor(()=>resolveSessionPack(root,s.id)===pack);
  lastHandoff=fs.readFileSync(handoffFile);
  console.log('ROUTED',pack,s.id,topic.task_id);
  await new Promise(r=>setTimeout(r,6000));
 }
 // Both sessions already exist; the handoff now points at Matt. Revisit Superpowers first.
 for(const {id,pack} of sessions){
  const prior=await api('/session/'+id+'/message');
  await api('/session/'+id+'/prompt_async',{agent:'bh-'+pack,parts:[{type:'text',text:'只做只读验收：调用 skill 工具，不传 name，列出本会话可用技能；不要调用其他工具或推进任务。完成后只答 DONE。'}]});
  const out=await waitFor(async()=>{const ms=(await api('/session/'+id+'/message')).slice(prior.length);const calls=ms.flatMap(m=>m.parts||[]);return calls.find(p=>p.tool==='skill'&&p.state?.status==='completed');});
  const own=pack==='superpowers'?'using-superpowers':'ask-matt';const foreign=pack==='superpowers'?'ask-matt':'using-superpowers';
  assert.ok(out.state.output.includes(own));assert.ok(!out.state.output.includes(foreign));
  console.log('PASS start-topic/resume catalog',pack);
 }
}finally{
 for(const {id} of sessions)await api('/session/'+id+'/abort',{}).catch(()=>{});
 const stateFile=path.join(root,'.opencode/bh-welcome-session.json');const st=JSON.parse(fs.readFileSync(stateFile,'utf8'));for(const {id} of sessions)delete st.sessions[id];fs.writeFileSync(stateFile,JSON.stringify(st,null,2)+'\n');
 if(lastHandoff&&fs.readFileSync(handoffFile).equals(lastHandoff)&&oldHandoff)fs.writeFileSync(handoffFile,oldHandoff);
}
