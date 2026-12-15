/** Read-only production plugin assembly check; never changes the session handoff. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {HOST_PLUGINS} from '../../.opencode/lib/bh-route-lib.js';
import {resolveMountForPack} from '../../.opencode/lib/bh-pack-mount-lib.js';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const oc=JSON.parse(fs.readFileSync(path.join(root,'.opencode/opencode.json'),'utf8'));
assert.equal(oc.default_agent,'build');
assert.deepEqual(oc.plugin,[...HOST_PLUGINS]);
for(const pack of ['chat','superpowers','mattpocock']){
 const mount=resolveMountForPack(root,pack,'test');
 assert.ok(!mount.error,`${pack}: ${mount.error}`);
 assert.equal(mount.active_pack,pack);
 assert.equal(mount.agent,'bh-'+pack);
}
for(const [file,id]of [['bh-pack-skills','bh.pack-skills'],['bh-session-welcome','bh.session-welcome.server'],['bh-dev-runtime','bh.dev-runtime']]){
 const mod=await import(pathToFileURL(path.join(root,'.opencode/plugins',file+'.js')));
 assert.equal(mod.default.id,id);
 const api=await mod.default.server({directory:root,client:null});
 try{
  if(file==='bh-pack-skills'){
   const cfg={permission:{'*':'allow'},skills:{}};await api.config(cfg);
   assert.ok(Array.isArray(cfg.skills.paths));
   assert.ok(api.tool.skill,'session-aware skill tool required');
   assert.equal(typeof api['chat.params'],'function');
  }else if(file==='bh-session-welcome'){
   assert.ok(api.tool.bh_choose_route);assert.ok(api.tool.bh_switch_agent);
   assert.equal(typeof api.event,'function');
  }else{
   assert.deepEqual(Object.keys(api.tool),['bh_continuation_stop']);
   for(const hook of ['event','tool.execute.before','tool.execute.after','experimental.session.compacting'])assert.equal(typeof api[hook],'function');
   assert.equal(typeof api.dispose,'function');
  }
 }finally{api.dispose?.();}
}
console.log('PASS current Pack mounts and all three production plugin surfaces (read-only)');
