import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRuntime} from '../../.opencode/lib/bh-dev-runtime/create-runtime.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
for(const rel of ['.opencode/agents/bh-dev-assist.md','.opencode/agents/bh-plan.md','.opencode/agents/bh-build.md','.opencode/lib/bh-dev-runtime/topic-stage-manager.js','tools/topic/bh-topic-gate.mjs'])assert.ok(!fs.existsSync(path.join(root,rel)),`retired entry remains: ${rel}`);
// Scan active executable/instruction surfaces. Upgrade removal and its negative tests
// intentionally retain retired IDs; historical reports/data are outside these roots.
const exceptions=new Set(['tools/bh-pack-migrate-split.mjs','verification/scripts/test-pack-offline-migration.mjs','verification/scripts/test-retired-assist-tools.mjs','verification/scripts/test-welcome-flow-policy.mjs','verification/scripts/live-start-topic-skills.mjs']);
function scan(dir){for(const ent of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){
 const rel=dir+'/'+ent.name;
 if(ent.isDirectory()){if(!['node_modules','dist','.git'].includes(ent.name))scan(rel);continue;}
 if(exceptions.has(rel)||!(/\.(?:m?js|ts|vue|yaml|json)$/.test(rel)||(/\.opencode\/(agents|commands)\//.test(rel)&&rel.endsWith('.md'))))continue;
 const text=fs.readFileSync(path.join(root,rel),'utf8');
 assert.ok(!text.includes('bh-dev-assist')&&!text.includes('topic-stage-manager'),`retired active reference: ${rel}`);
}}
for(const dir of ['.opencode/lib','.opencode/plugins','.opencode/agents','.opencode/commands','tools','verification/scripts','bh-web/src'])scan(dir);
const runtime=createRuntime({root,client:null});
try {
 for(const name of ['bh_runtime_ensure_role','bh_runtime_start_work','bh_runtime_stop'])assert.equal(runtime.tools[name],undefined,`retired tool must not be advertised: ${name}`);
 assert.ok(runtime.tools.bh_continuation_stop,'shared stop tool must remain');
 const stop=await runtime.tools.bh_continuation_stop.execute({},{sessionID:'retired-tool-regression'});
 assert.equal(stop.metadata.stopped,true);
 await assert.rejects(runtime.hooks['tool.execute.before']({tool:'task',agent:'bh-worker-backend'},{}),/禁止再开 task/);
 await runtime.hooks['tool.execute.before']({tool:'task',agent:'bh-superpowers'},{});
 for(const hook of ['event','tool.execute.after','experimental.session.compacting','experimental.compaction.autocontinue'])assert.equal(typeof runtime.hooks[hook],'function',hook+' must remain');
 assert.equal(runtime.managers.topicStage,undefined,'retired stage manager must not be mounted');
 console.log('PASS retired tool removal; shared continuation, compaction, proximity and worker guard remain');
} finally {runtime.dispose();}
