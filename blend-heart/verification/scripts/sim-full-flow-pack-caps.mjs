/** Shared runtime integration regression, isolated from user configuration and sessions.
 * Retains the shared cases from the former mixed workflow simulation.
 * Run: node verification/scripts/sim-full-flow-pack-caps.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createRuntime} from '../../.opencode/lib/bh-dev-runtime/create-runtime.js';
import {NUDGE_MARKER} from '../../.opencode/lib/bh-continuation-lib.js';

const root=fs.mkdtempSync(path.join(os.tmpdir(),'bh-shared-flow-'));
const write=(rel,text)=>{const p=path.join(root,rel);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,text);};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const prompts=[];
const pending=new Map();
let runtime;
try{
 write('registry/packs.yaml','packs:\n  enabled:\n    entry: test-agent\n  disabled:\n    entry: test-agent\n');
 write('registry/system-capabilities.yaml',`system_capabilities_version: 1
capabilities:
  proximity_agents:
    default: false
  compaction_preserve:
    default: false
  weak_continuation:
    default: false
`);
 for(const [pack,on]of [['enabled',true],['disabled',false]])write(`packs/${pack}/system-capabilities.yaml`,`capabilities:\n  proximity_agents: ${on}\n  compaction_preserve: ${on}\n  weak_continuation: ${on}\n`);
 write('.opencode/bh-welcome-session.json',JSON.stringify({sessions:{on:{pack:'enabled'},off:{pack:'disabled'}}}));
 // The existing compaction pointer resolver also reads the local handoff.
 write('.opencode/bh-session-load.json',JSON.stringify({packId:'enabled'}));
 write('control/continuation/continuation.yaml',`continuation_version: 1
max_nudges_per_session: 2
cooldown_ms: 1
idle_debounce_ms: 1
incomplete:
  kind: open_todos
nudge:
  message: '${NUDGE_MARKER} shared-nudge'
clear_on_user_message: true
`);
 write('packs/enabled/continuation.yaml',`nudge:\n  message: '${NUDGE_MARKER} pack-nudge'\n  agent: test-agent\n`);
 write('control/compaction-preserve/compaction-preserve.yaml','compaction_preserve_version: 1\nread_in_order: [notes.md]\nresume_hint: resume-test\n');
 write('notes.md','# fixture notes\n');
 write('work/AGENTS.md','# fixture rule\nshared-agent-rule\n');
 write('work/sub/file.ts','export {};\n');
 const client={
  session:{
   async get(){return {data:{agent:'test-agent',model:{providerID:'test',modelID:'test'}}};},
   async prompt(args){prompts.push(args);return {data:{}};},
   async todo({path:p}){return {data:pending.get(p.id)||[]};},
  },
  tui:{async showToast(){}},
 };
 runtime=createRuntime({root,client});
 const event=(type,sid,extra={})=>runtime.hooks.event({event:{type,properties:{sessionID:sid,...extra}}});
 const idle=async sid=>{await event('session.idle',sid);await sleep(30);};
 const cycle=async sid=>{await event('session.status',sid,{status:{type:'busy'}});await idle(sid);};
 const nudges=sid=>prompts.filter(p=>p.path.id===sid&&p.body.parts[0].text.includes(NUDGE_MARKER));
 const read=async sid=>{const out={output:'file contents'};await runtime.hooks['tool.execute.after']({tool:'read',sessionID:sid,args:{filePath:path.join(root,'work/sub/file.ts')}},out);return out.output;};

 assert.ok((await read('on')).includes('shared-agent-rule'));
 assert.ok(!(await read('on')).includes('shared-agent-rule'),'proximity dedupes within a session');
 assert.ok(!(await read('off')).includes('shared-agent-rule'),'disabled Pack skips proximity');
 await event('session.deleted','on');
 assert.ok((await read('on')).includes('shared-agent-rule'),'deleted session clears proximity state');
 console.log('PASS shared proximity: on/off, dedupe, session cleanup');

 const onContext={context:[]},offContext={context:[]};
 await runtime.hooks['experimental.session.compacting']({sessionID:'on'},onContext);
 await runtime.hooks['experimental.session.compacting']({sessionID:'off'},offContext);
 assert.ok(onContext.context[0].includes('notes.md'));
 assert.equal(offContext.context.length,0);
 prompts.length=0;
 await runtime.hooks['experimental.compaction.autocontinue']({sessionID:'off'},{enabled:true});
 assert.equal(prompts.length,0,'disabled Pack skips restore');
 await runtime.hooks['experimental.compaction.autocontinue']({sessionID:'on'},{enabled:false});
 assert.equal(prompts.length,0,'host-disabled autocontinue skips restore');
 await runtime.hooks['experimental.compaction.autocontinue']({sessionID:'on'},{enabled:true});
 const restores=()=>prompts.filter(p=>p.body.parts[0].text.includes('compaction-restore'));
 assert.equal(restores().length,1);
 assert.equal(restores()[0].body.noReply,true);
 assert.equal(restores()[0].body.agent,'test-agent');
 await event('session.compacted','on');
 assert.equal(restores().length,1,'event does not duplicate recent restore');
 await event('session.deleted','on');
 await event('session.compacted','on');
 assert.equal(restores().length,2,'session deletion clears restore cooldown');
 console.log('PASS shared compaction: on/off, host switch, noReply, cooldown, cleanup');

 prompts.length=0;
 pending.set('on',[{content:'pending',status:'pending'}]);
 pending.set('off',[{content:'pending',status:'pending'}]);
 await idle('on');assert.equal(nudges('on').length,0,'cold idle must not nudge');
 await cycle('off');assert.equal(nudges('off').length,0,'disabled Pack must not nudge');
 await cycle('on');assert.equal(nudges('on').length,1);
 assert.ok(nudges('on')[0].body.parts[0].text.includes('pack-nudge'));
 assert.equal(nudges('on')[0].body.agent,'test-agent');
 await idle('on');assert.equal(nudges('on').length,1,'idle cannot recursively nudge');
 await runtime.tools.bh_continuation_stop.execute({},{sessionID:'on'});
 await cycle('on');assert.equal(nudges('on').length,1,'stop prevents nudge');
 await runtime.hooks['chat.message']({sessionID:'on'},{parts:[{type:'text',text:NUDGE_MARKER+' automatic'}]});
 assert.equal(runtime.managers.continuation.isStopped('on'),true);
 await runtime.hooks['chat.message']({sessionID:'on',synthetic:true},{parts:[{type:'text',text:'synthetic message'}]});
 assert.equal(runtime.managers.continuation.isStopped('on'),true);
 await runtime.hooks['chat.message']({sessionID:'on'},{parts:[{type:'text',text:'继续'}]});
 await idle('on');assert.equal(nudges('on').length,2,'human message resumes nudge');
 await cycle('on');assert.equal(nudges('on').length,2,'per-session limit still enforced');
 await event('session.deleted','on');
 pending.set('on',[]);await cycle('on');assert.equal(nudges('on').length,2,'completed todos do not nudge');
 pending.set('on',[{content:'pending',status:'pending'}]);
 await cycle('on');assert.equal(nudges('on').length,3,'deleted session clears the nudge count');
 console.log('PASS shared continuation: session hooks, on/off, Pack message, stop/reset, limits, cleanup');
}finally{
 runtime?.dispose();
 const resolved=fs.realpathSync(root),temp=fs.realpathSync(os.tmpdir());
 assert.equal(path.dirname(resolved),temp);assert.ok(path.basename(resolved).startsWith('bh-shared-flow-'));
 fs.rmSync(resolved,{recursive:true,force:true});
}
