import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BhPackSkillsPlugin } from '../../.opencode/plugins/bh-pack-skills.js';
import {bootstrapRoutedSession} from '../../.opencode/lib/bh-batch-session-bootstrap-lib.js';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh-session-skills-'));
const oldHome = process.env.BH_CONFIG_HOME;
process.env.BH_CONFIG_HOME = path.join(root, 'user-config');
function put(rel, text) { const f=path.join(root,rel);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,text); }
try {
  put('registry/packs.yaml', 'packs_version: 1\ncommon_skills: [skills/global]\npacks:\n  superpowers:\n    entry: sp-entry\n    skills: [skills/pack/superpowers]\n  mattpocock:\n    entry: matt-entry\n    skills: [skills/pack/mattpocock]\n');
  put('control/pack-load.yaml','disabled_packs: []\nlocal_skills: false\n');
  for (const [dir,name] of [['global','common'],['pack/superpowers','sp-entry'],['pack/mattpocock','matt-entry']]) put(`skills/${dir}/${name}/SKILL.md`,`---\nname: ${name}\ndescription: ${name} description\n---\nBODY_${name}`);
  put('.opencode/bh-welcome-session.json',JSON.stringify({sessions:{sp:{pack:'superpowers'},matt:{pack:'mattpocock'}}}));
  put('.opencode/bh-session-load.json',JSON.stringify({packId:'mattpocock'}));
  const parents={child:'sp',batchChild:'batch',cycleA:'cycleB',cycleB:'cycleA'};
  const client={session:{get:async ({path:p})=>({data:{parentID:parents[p.id]||null}})}};
  const hooks=await BhPackSkillsPlugin({directory:root,client});
  assert.ok(hooks.tool?.skill, 'skill execution must be session-scoped, not the global native mount');
  const ctx=id=>({sessionID:id,metadata(){},ask:async()=>{}});
  const sp=await hooks.tool.skill.execute({name:'sp-entry'},ctx('sp'));
  assert.match(sp,/BODY_sp-entry/);
  await assert.rejects(()=>hooks.tool.skill.execute({name:'matt-entry'},ctx('sp')),/not available|不可用/);
  assert.match(await hooks.tool.skill.execute({name:'matt-entry'},ctx('matt')),/BODY_matt-entry/);
  await assert.rejects(()=>hooks.tool.skill.execute({name:'sp-entry'},ctx('matt')),/not available|不可用/);
  assert.match(await hooks.tool.skill.execute({name:'sp-entry'},ctx('child')),/BODY_sp-entry/);
  for(const id of ['sp','matt','unknown']) assert.match(await hooks.tool.skill.execute({name:'common'},ctx(id)),/BODY_common/);
  await assert.rejects(()=>hooks.tool.skill.execute({name:'sp-entry'},ctx('unknown')),/not available|不可用/);
  await assert.rejects(()=>hooks.tool.skill.execute({name:'../../pack/mattpocock/matt-entry'},ctx('sp')),/not available|不可用/);
  const outputs=await Promise.all(['sp','matt'].map(async sessionID=>{const out={system:[]};await hooks['experimental.chat.system.transform']({sessionID},out);return out.system.join('\n');}));
  assert.match(outputs[0],/sp-entry/);assert.doesNotMatch(outputs[0],/matt-entry/);
  assert.match(outputs[1],/matt-entry/);assert.doesNotMatch(outputs[1],/sp-entry/);
  // Changing the global handoff cannot alter either existing session.
  put('.opencode/bh-session-load.json',JSON.stringify({packId:'superpowers'}));
  assert.match(await hooks.tool.skill.execute({name:'matt-entry'},ctx('matt')),/BODY_matt-entry/);
  // Same name in two Packs must resolve to the session's actual file.
  for(const pack of ['superpowers','mattpocock']) put(`skills/pack/${pack}/shared/SKILL.md`,`---\nname: shared\ndescription: shared\n---\nBODY_${pack}`);
  assert.match(await hooks.tool.skill.execute({name:'shared'},ctx('sp')),/BODY_superpowers/);
  assert.match(await hooks.tool.skill.execute({name:'shared'},ctx('matt')),/BODY_mattpocock/);
  // A higher-priority Pack duplicate wins over a common copy.
  put('skills/global/shared/SKILL.md','---\nname: shared\n---\nBODY_common_shared');
  assert.match(await hooks.tool.skill.execute({name:'shared'},ctx('sp')),/BODY_superpowers/);
  put('extra/batch-only/SKILL.md','---\nname: batch-only\ndescription: batch\n---\nBODY_batch_only');
  bootstrapRoutedSession(root,'batch',{agentId:'build',skillPaths:['extra']});
  assert.match(await hooks.tool.skill.execute({name:'batch-only'},ctx('batch')),/BODY_batch_only/);
  await assert.rejects(()=>hooks.tool.skill.execute({name:'batch-only'},ctx('sp')),/not available/);
  await assert.rejects(()=>hooks['tool.execute.before']({sessionID:'sp',tool:'skill'},{args:{name:'matt-entry'}}),/not available/);
  const definition={description:'Available skills: matt-entry'};
  await hooks['tool.definition']({toolID:'skill'},definition);
  assert.doesNotMatch(definition.description,/matt-entry/);
  await assert.rejects(()=>hooks.tool.skill.execute({name:'sp-entry'},{...ctx('sp'),ask:async()=>{throw Error('host denied');}}),/host denied/);
  const cfg={};await hooks.config(cfg);assert.ok(!cfg.skills.paths.some(p=>p.includes('skills/pack')));
  put('skills/global/broken/SKILL.md','---\ndescription: [unclosed\n---\nBAD');
  assert.match(await hooks.tool.skill.execute({name:'sp-entry'},ctx('sp')),/BODY_sp-entry/);
  assert.doesNotMatch(await hooks.tool.skill.execute({},ctx('sp')),/broken/);
  await assert.rejects(()=>hooks.tool.skill.execute({name:'broken'},ctx('sp')),/not available/);
  const fresh=await BhPackSkillsPlugin({directory:root,client});
  assert.match(await fresh.tool.skill.execute({name:'batch-only'},ctx('batchChild')),/BODY_batch_only/);
  await assert.rejects(()=>fresh.tool.skill.execute({name:'sp-entry'},ctx('cycleA')),/not available/);
  // Full duplicate precedence: flow > pack_common > local > common.
  put('control/pack-load.yaml','disabled_packs: []\nlocal_skills: true\n');
  put('registry/packs.yaml',fs.readFileSync(path.join(root,'registry/packs.yaml'),'utf8').replace('packs:\n','pack_common_skills: [skills/hourly]\npacks:\n'));
  for(const dir of ['global','local','hourly','pack/superpowers']) put(`skills/${dir}/priority/SKILL.md`,`---\nname: priority\n---\nPRIORITY_${dir}`);
  assert.match(await fresh.tool.skill.execute({name:'priority'},ctx('sp')),/PRIORITY_pack\/superpowers/);
  assert.match(await fresh.tool.skill.execute({name:'priority'},ctx('matt')),/PRIORITY_hourly/);
  assert.match(await fresh.tool.skill.execute({name:'priority'},ctx('unknown')),/PRIORITY_local/);
  bootstrapRoutedSession(root,'rebound',{agentId:'bh-superpowers',packId:'superpowers'});
  bootstrapRoutedSession(root,'rebound',{agentId:'build',packId:null,skillPaths:['extra']});
  assert.match(await fresh.tool.skill.execute({name:'batch-only'},ctx('rebound')),/BODY_batch_only/);
  await assert.rejects(()=>fresh.tool.skill.execute({name:'sp-entry'},ctx('rebound')),/not available/);
  console.log('PASS session skill isolation: own/cross/common/unknown/child/concurrent/handoff');
} finally { if(oldHome===undefined)delete process.env.BH_CONFIG_HOME;else process.env.BH_CONFIG_HOME=oldHome;fs.rmSync(root,{recursive:true,force:true}); }
