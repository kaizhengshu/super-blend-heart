import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BhSessionSkillsTui } from '../../.opencode/tui-plugins/bh-session-skills.js';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'bh-tui-skills-'));
const previous=process.env.BH_CONFIG_HOME;
process.env.BH_CONFIG_HOME=path.join(root,'user');
function put(rel,text){const p=path.join(root,rel);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,text);}
try {
  put('registry/packs.yaml','packs_version: 1\ncommon_skills: [skills/global]\npacks:\n  superpowers:\n    entry: using-superpowers\n    skills: [skills/pack/superpowers]\n  mattpocock:\n    entry: ask-matt\n    skills: [skills/pack/mattpocock]\n');
  put('control/pack-load.yaml','disabled_packs: []\nlocal_skills: false\n');
  for(const [dir,name] of [['global','common'],['pack/superpowers','using-superpowers'],['pack/mattpocock','ask-matt'],['extra','selected']])put(`skills/${dir}/${name}/SKILL.md`,`---\nname: ${name}\ndescription: test\n---\nTest only.`);
  put('.opencode/bh-welcome-session.json',JSON.stringify({sessions:{sp:{pack:'superpowers'},matt:{pack:'mattpocock'},batch:{source:'batch',skill_paths:['skills/extra']}}}));
  let command,dialog,disposed=false;const appended=[];
  const api={route:{current:{name:'session',params:{sessionID:'sp'}}},state:{path:{directory:root}},client:{session:{get:async({sessionID})=>({data:{parentID:sessionID==='child'?'sp':null}})},tui:{appendPrompt:async p=>appended.push(p.text)}},ui:{DialogSelect:p=>p,dialog:{setSize(){},clear(){},replace:render=>{dialog=render();}},toast:p=>{throw Error(p.message);}},keymap:{registerLayer:layer=>{assert.equal(layer.priority,100);command=layer.commands[0];return()=>{disposed=true;};}},lifecycle:{onDispose(fn){this.dispose=fn;}}};
  await BhSessionSkillsTui(api);assert.equal(command.name,'prompt.skills');assert.equal(command.slashName,'skills');
  for(const [sessionID,own,foreign] of [['sp','using-superpowers','ask-matt'],['matt','ask-matt','using-superpowers'],['sp','using-superpowers','ask-matt'],['child','using-superpowers','ask-matt'],['batch','selected','ask-matt']]){
    api.route.current={name:'session',params:{sessionID}};await command.run();
    assert.ok(dialog.options.some(o=>o.value===own));assert.ok(!dialog.options.some(o=>o.value===foreign));
  }
  await dialog.onSelect({value:'selected'});assert.match(appended[0],/skill.*selected/);
  api.route.current={name:'session',params:{sessionID:'sp'}};await dialog.onSelect({value:'selected'});assert.equal(appended.length,1,'stale dialog must not insert in another session');
  api.lifecycle.dispose();assert.ok(disposed);
  console.log('PASS TUI: native Skills entry, Pack switching, child, selected batch skills, draft-only selection, stale-session guard');
} finally { if(previous===undefined)delete process.env.BH_CONFIG_HOME;else process.env.BH_CONFIG_HOME=previous;fs.rmSync(root,{recursive:true,force:true}); }
