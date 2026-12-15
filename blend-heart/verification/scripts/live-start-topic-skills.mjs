/** Drive the real start-topic questions and resume existing topics without editing their artifacts. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {listTopicsNewestFirst,loadPackOutputs} from '../../.opencode/lib/bh-topic-contract-lib.js';
import {resolveTopicContext} from '../../.opencode/lib/bh-batch-topic-lib.js';
import {resolveSessionPack} from '../../.opencode/lib/bh-pack-mount-lib.js';
import {resolveLoadResult} from '../../.opencode/lib/bh-load-result-lib.js';
import {sessionSkillCatalog} from '../../.opencode/lib/bh-session-skills-lib.js';
import {createOpencodeClient} from '../../.opencode/node_modules/@opencode-ai/sdk/dist/v2/client.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const health=await fetch('http://127.0.0.1:8787/api/v1/health').then(r=>r.json());
assert.ok(health.opencode?.ok && health.opencode.managed);
const sdk=createOpencodeClient({baseUrl:health.opencode.url,directory:root,throwOnError:true});
const retiredTools=['bh_runtime_ensure_role','bh_runtime_start_work','bh_runtime_stop'];
const toolIds=(await sdk.tool.ids({directory:root})).data;
for(const name of retiredTools)assert.ok(!toolIds.includes(name),'retired tool registered: '+name);
assert.ok(toolIds.includes('bh_continuation_stop'),'shared continuation tool must remain');
const agents=(await sdk.app.agents({directory:root})).data;
for(const name of ['bh-dev-assist','bh-plan','bh-build'])assert.ok(!agents.some(a=>a.name===name),'retired agent registered: '+name);
async function api(route,body){
 const common={directory:root};let result;
 if(route==='/question')result=await sdk.question.list(common);
 else if(route.startsWith('/question/'))result=await sdk.question.reply({...common,requestID:route.split('/')[2],...body});
 else if(route==='/session')result=await sdk.session.create({...common,...body});
 else {const [,id,action]=route.match(/^\/session\/([^/]+)\/(.+)$/)||[];assert.ok(id,'unsupported SDK route '+route);const params={...common,sessionID:id,...body};
  if(action==='message')result=await sdk.session.messages(params);
  else if(action==='prompt_async')result=await sdk.session.promptAsync(params);
  else if(action==='abort')result=await sdk.session.abort(params);
  else throw Error('unsupported SDK action '+action);
 }return result.data;
}
async function waitFor(fn){for(let i=0;i<45;i++){const result=await fn();if(result)return result;await new Promise(r=>setTimeout(r,1000));}throw Error('timeout');}
const topics=listTopicsNewestFirst(root,{limit:100});
const sessions=[];
const createdTopics=[];
const handoffFile=path.join(root,'.opencode/bh-session-load.json');
const oldHandoff=fs.existsSync(handoffFile)?fs.readFileSync(handoffFile):null;
let lastHandoff=null;
try{
 for(const pack of ['superpowers','mattpocock']){
  let topic=topics.find(t=>t.pack_id===pack);if(!process.argv.includes('--new'))assert.ok(topic,'existing topic required: '+pack);
  const newName='SDK-new-topic-skill-'+pack+'-'+Date.now();
  const s=await api('/session',{title:'Start-topic skill regression '+pack,permission:[{permission:'question',pattern:'*',action:'allow'}]});sessions.push({id:s.id,pack});
  console.log('START',pack,s.id);
  await api('/session/'+s.id+'/prompt_async',{agent:'bh-welcome',parts:[{type:'text',text:'/bh-start-topic'}]});
  const q=await waitFor(async()=> (await api('/question')).find(q=>q.sessionID===s.id));
  // Use the real continuation menu, then answer the task picker. --direct checks the task-id shortcut.
  if(process.argv.includes('--new')) {
   const option=q.questions.flatMap(q=>q.options||[]).find(o=>pack==='superpowers'?o.label.startsWith('Superpowers'):o.label.startsWith('Matt'));assert.ok(option);
   await api('/question/'+q.id+'/reply',{answers:[[option.label]]});
   const details=await waitFor(async()=>(await api('/question')).find(next=>next.sessionID===s.id&&next.id!==q.id));
   const answers=details.questions.map(item=>item.header==='业务系统'?[item.options[0].label]:[newName]);
   await api('/question/'+details.id+'/reply',{answers});
  }
  else if(process.argv.includes('--direct'))await api('/question/'+q.id+'/reply',{answers:[[topic.task_id]]});
  else {
   const option=q.questions.flatMap(q=>q.options||[]).find(o=>o.label.includes('继续已有任务'));assert.ok(option);
   await api('/question/'+q.id+'/reply',{answers:[[option.label]]});
   const pick=await waitFor(async()=>(await api('/question')).find(next=>next.sessionID===s.id&&next.id!==q.id));
   await api('/question/'+pick.id+'/reply',{answers:[[topic.task_id]]});
  }
  await waitFor(()=>resolveSessionPack(root,s.id)===pack);
  if(process.argv.includes('--new')) {
   topic=listTopicsNewestFirst(root,{limit:100}).find(t=>t.topic===newName);assert.ok(topic,'new topic contract must exist');createdTopics.push(topic);
  }
  lastHandoff=fs.readFileSync(handoffFile);
  console.log('ROUTED',pack,s.id,topic.task_id);
  await new Promise(r=>setTimeout(r,6000));
 }
 // Both sessions already exist; the handoff now points at Matt. Revisit Superpowers first.
 for(const {id,pack} of sessions){
  const prior=await api('/session/'+id+'/message');
  await api('/session/'+id+'/prompt_async',{agent:'bh-'+pack,parts:[{type:'text',text:'只做只读验收：调用 skill 工具，不传 name，列出本会话可用技能；不要调用其他工具或推进任务。完成后只答 DONE。'}]});
  const out=await waitFor(async()=>{const ms=(await api('/session/'+id+'/message')).slice(prior.length);const calls=ms.flatMap(m=>m.parts||[]);return calls.find(p=>p.tool==='skill'&&p.state?.status==='completed');});
  const own=pack==='superpowers'?'using-superpowers':'ask-matt';
  // Explicit common mounts may intentionally contain other Packs' skills. Compare
  // the complete configured catalog instead of treating shared names as leakage.
  const expected=sessionSkillCatalog(resolveLoadResult(root,{mode:'pack',packIdOverride:pack}));
  const actual=[...out.state.output.matchAll(/^- ([^:]+):/gm)].map(m=>m[1]);
  assert.ok(actual.includes(own));assert.deepEqual(actual.sort(),[...expected.keys()].sort());
  const allMessages=await api('/session/'+id+'/message');
  const allCalls=allMessages.flatMap(m=>m.parts||[]).filter(p=>p.type==='tool');
  assert.ok(!allCalls.some(p=>retiredTools.includes(p.tool)),'wizard must not call retired tools');
  assert.ok(!allCalls.some(p=>p.state?.status==='error'),'wizard must not hide extra tool failures: '+JSON.stringify(allCalls.filter(p=>p.state?.status==='error')));
  console.log('PASS start-topic/resume catalog',pack);
 }
}finally{
 for(const {id} of sessions)await api('/session/'+id+'/abort',{}).catch(()=>{});
 const stateFile=path.join(root,'.opencode/bh-welcome-session.json');const st=JSON.parse(fs.readFileSync(stateFile,'utf8'));for(const {id} of sessions)delete st.sessions[id];fs.writeFileSync(stateFile,JSON.stringify(st,null,2)+'\n');
 if(lastHandoff&&fs.readFileSync(handoffFile).equals(lastHandoff)&&oldHandoff)fs.writeFileSync(handoffFile,oldHandoff);
 for(const topic of createdTopics){
  const ctx=resolveTopicContext(root,{topicId:topic.task_id,packId:topic.pack_id});assert.ok(ctx.ok);
  const base=fs.realpathSync.native(loadPackOutputs(root)[topic.pack_id].outputAbs),target=fs.realpathSync.native(ctx.topicDir);
  assert.ok(target.startsWith(base+path.sep)&&path.basename(target).startsWith('SDK-new-topic-skill-'));
  assert.equal(ctx.taskId,topic.task_id);fs.rmSync(target,{recursive:true,force:true});
 }
}
