import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {matchExcludes} from '../../tools/bh-base-update/lib/util.mjs';
import { prepareOpencodeEnvironment, rebaseHostConfig } from '../../.opencode/lib/bh-opencode-environment-lib.js';
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'bh-host-env-'));
try {
 const configRoot=path.join(temp,'user-config'), src=path.join(configRoot,'opencode');fs.mkdirSync(src,{recursive:true});
 fs.mkdirSync(path.join(src,'skills/native-only'),{recursive:true});fs.writeFileSync(path.join(src,'skills/native-only/SKILL.md'),'native');
 fs.writeFileSync(path.join(src,'opencode.jsonc'),'{ // keep configuration semantics\n"model":"test/model","provider":{"test":{"options":{"apiKey":"{file:./secret.txt}"}}},"plugin":["./local.js",["npm-plugin",{"foo":1}]],"instructions":["./rules/*.md"],"skills":{"paths":["skills"]},}');
 fs.writeFileSync(path.join(src,'config.json'),' {"theme":"old"} ');
 const base={XDG_CONFIG_HOME:configRoot,XDG_DATA_HOME:'unchanged-data',OPENCODE_CONFIG:'explicit.json',HOME:'unchanged-home'};
 const env=prepareOpencodeEnvironment(path.join(temp,'bh'),base);
 assert.equal(env.OPENCODE_DISABLE_EXTERNAL_SKILLS,'true');assert.equal(env.XDG_DATA_HOME,base.XDG_DATA_HOME);assert.equal(env.HOME,base.HOME);assert.equal(env.OPENCODE_CONFIG,base.OPENCODE_CONFIG);assert.equal(base.XDG_CONFIG_HOME,configRoot);
 const copied=JSON.parse(fs.readFileSync(path.join(env.XDG_CONFIG_HOME,'opencode/opencode.jsonc'),'utf8'));
 assert.equal(copied.model,'test/model');assert.equal(copied.skills,undefined);assert.match(copied.plugin[0],/^file:/);assert.equal(copied.plugin[1][0],'npm-plugin');assert.ok(copied.provider.test.options.apiKey.includes('secret.txt'));assert.ok(!copied.provider.test.options.apiKey.includes('./secret'));
 assert.ok(!fs.existsSync(path.join(env.XDG_CONFIG_HOME,'opencode/skills')));assert.ok(fs.existsSync(path.join(src,'skills/native-only/SKILL.md')));
 fs.unlinkSync(path.join(src,'config.json'));prepareOpencodeEnvironment(path.join(temp,'bh'),env);assert.ok(!fs.existsSync(path.join(env.XDG_CONFIG_HOME,'opencode/config.json')));
 assert.throws(()=>rebaseHostConfig('{ bad',path.join(src,'bad.json')),/Invalid OpenCode config/);
 const excludes=JSON.parse(fs.readFileSync(fileURLToPath(new URL('../../tools/bh-base-update/release-excludes.json',import.meta.url)),'utf8')).excludes;
 assert.ok(matchExcludes('.opencode/.bh-host-config/opencode/opencode.jsonc',excludes),'generated provider config must never ship in release');
 console.log('PASS managed config isolation, native skills excluded, JSONC/providers/path references preserved, refresh');
} finally {fs.rmSync(temp,{recursive:true,force:true});}
