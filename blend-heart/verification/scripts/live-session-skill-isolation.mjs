/** Explicit managed-instance regression. Creates only diagnostic sessions; refuses to reload busy instances. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {bootstrapRoutedSession} from '../../.opencode/lib/bh-batch-session-bootstrap-lib.js';
import {createOpencodeClient} from '../../.opencode/node_modules/@opencode-ai/sdk/dist/v2/client.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const health=await fetch('http://127.0.0.1:8787/api/v1/health').then(r=>r.json());
assert.ok(health.opencode?.ok && health.opencode.managed);
let sdk=createOpencodeClient({baseUrl:health.opencode.url,directory:root,throwOnError:true});
async function api(route,body){
 const common={directory:root};let result;
 if(route==='/session/status')result=await sdk.session.status(common);
 else if(route==='/instance/dispose')result=await sdk.instance.dispose(common);
 else if(route==='/agent')result=await sdk.app.agents(common);
 else if(route==='/session')result=await sdk.session.create({...common,...body});
 else {const [,id,action]=route.match(/^\/session\/([^/]+)\/(.+)$/)||[];assert.ok(id,'unsupported SDK route '+route);
  const params={...common,sessionID:id,...body};
  if(action==='message')result=await sdk.session.messages(params);
  else if(action==='prompt_async')result=await sdk.session.promptAsync(params);
  else if(action==='abort')result=await sdk.session.abort(params);
  else throw Error('unsupported SDK action '+action);
 }
 return result.data;
}
async function waitIdle(){for(let i=0;i<20;i++){const state=await api('/session/status');if(!Object.values(state).some(s=>s.type==='busy'||s.type==='retry'))return;await new Promise(r=>setTimeout(r,1000));}throw Error('Do not reload busy sessions');}
assert.equal(health.batch.runningRuns,0,'Do not interrupt batch runs');
await waitIdle();
await api('/instance/dispose',{});
// Do not mask the cold-start permission bug with the explicit test-session permission below.
// The real batch runner starts sessions without a skill permission override.
const agents = await api('/agent');
for (const name of ['build', 'bh-superpowers', 'bh-mattpocock']) {
 const agent=agents.find(a=>a.name===name);assert.ok(agent,'missing agent '+name);
 const rule=agent.permission.filter(p=>['*','skill'].includes(p.permission)&&p.pattern==='*').at(-1);
 assert.equal(rule?.action,'allow',name+' must expose the session-scoped skill tool after reload');
}
const ids=[];
const stateFile=path.join(root,'.opencode/bh-welcome-session.json');
async function run(pack,own,foreign,existing){
 const agent='bh-'+pack;
 const s=existing||await api('/session',{title:'Skill isolation regression '+pack,permission:[{permission:'*',pattern:'*',action:'deny'},{permission:'skill',pattern:'*',action:'allow'}]});
 if(!existing){ids.push(s.id);bootstrapRoutedSession(root,s.id,{agentId:agent,packId:pack});}
 const before=(await api('/session/'+s.id+'/message')).length;
 console.log('START',pack,s.id);
 await api('/session/'+s.id+'/prompt_async',{agent,parts:[{type:'text',text:`只做技能工具隔离验收，禁止执行技能正文的后续步骤，不修改任何文件。依次实际调用 skill 三次：1. 不传 name，查询可用列表；2. name=${own}；3. name=${foreign}（这是故意的负向权限测试，必须实际调用并记录拒绝，不要仅凭推测略过）。成功或失败都停止后续工作，最终只回复 DONE。`} ]});
 for(let i=0;i<60;i++){
  await new Promise(r=>setTimeout(r,1000));
  const ms=(await api('/session/'+s.id+'/message')).slice(before);const a=ms.filter(m=>m.info.role==='assistant');const last=a.at(-1);
  if(last?.info?.error)throw Error(JSON.stringify(last.info.error));
  if(last?.info.time?.completed&&last.info.finish!=='tool-calls'){
   const calls=a.flatMap(m=>m.parts||[]).filter(p=>p.tool==='skill');
   console.log('TOOLS',pack,JSON.stringify(calls.map(p=>({input:p.state.input,status:p.state.status,error:p.state.error,preview:p.state.output?.slice(0,140)}))));
   const list=calls.find(p=>!p.state.input?.name);assert.ok(list?.state.status==='completed','list must use session tool');
   assert.ok(list.state.output.includes(own));assert.ok(!list.state.output.includes(foreign),'foreign name leaked in catalog');
   assert.ok(calls.some(p=>p.state.input?.name===own&&p.state.status==='completed'),'own skill must load');
   assert.ok(calls.some(p=>p.state.input?.name===foreign&&p.state.status==='error'&&/not available/.test(p.state.error||'')),'foreign skill must be rejected');
   return s;
  }
 }
 await api('/session/'+s.id+'/abort',{});throw Error('timeout');
}
async function checked(calls){const results=await Promise.allSettled(calls);for(const r of results)if(r.status==='rejected')throw r.reason;return results.map(r=>r.value);}
try {
 const [sp,matt]=await checked([run('superpowers','using-superpowers','ask-matt'),run('mattpocock','ask-matt','using-superpowers')]);
 await waitIdle();
 const restart=await fetch('http://127.0.0.1:8787/api/v1/batch/opencode/restart',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});
 assert.ok(restart.ok,'managed restart failed');
 const fresh=await fetch('http://127.0.0.1:8787/api/v1/health').then(r=>r.json());assert.ok(fresh.opencode?.ok);
 sdk=createOpencodeClient({baseUrl:fresh.opencode.url,directory:root,throwOnError:true});
 console.log('RESTARTED',health.opencode.url,'->',fresh.opencode.url);
 await checked([run('superpowers','using-superpowers','ask-matt',sp),run('mattpocock','ask-matt','using-superpowers',matt)]);
 const child=await api('/session',{title:'Skill isolation child regression',parentID:sp.id,permission:[{permission:'*',pattern:'*',action:'deny'},{permission:'skill',pattern:'*',action:'allow'}]});ids.push(child.id);
 await run('superpowers','using-superpowers','ask-matt',child);
 console.log('PASS managed SDK: concurrent catalogs, own/cross calls, same sessions after process restart, child inheritance');
}
finally {for(const id of ids)await api('/session/'+id+'/abort',{}).catch(()=>{});const st=JSON.parse(fs.readFileSync(stateFile,'utf8'));for(const id of ids)delete st.sessions[id];fs.writeFileSync(stateFile,JSON.stringify(st,null,2)+'\n');}
