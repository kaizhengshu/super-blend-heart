import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {ensureRongrongUserData} from '../../bh-agent/personal/user-storage.mjs';
import {savePreferences,readPreferences} from '../../bh-agent/personal/preferences.mjs';
import {readCompanionConfig} from '../../.opencode/lib/bh-companion-config-lib.js';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'rongrong-storage-'));
try {
  for(const [name,body] of Object.entries({'control/agents/rongrong-session.json':'{"sessionId":"old"}','bh-agent/reports/r.md':'report','bh-agent/dialogues/r.md':'dialogue','bh-agent/control/companion.yaml':'reportsDir: bh-agent/reports\n'})) {const file=path.join(root,name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,body);}
  const dir=ensureRongrongUserData(root);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir,'chat/session.json'))).sessionId,'old');
  assert.equal(fs.readFileSync(path.join(dir,'reports/r.md'),'utf8'),'report');
  fs.writeFileSync(path.join(dir,'reports/r.md'),'new');ensureRongrongUserData(root);
  assert.equal(fs.readFileSync(path.join(dir,'reports/r.md'),'utf8'),'new');
  assert.ok(fs.existsSync(path.join(root,'bh-agent/reports/r.md')));
  assert.equal(readCompanionConfig(root).sessionState,'config/blend-heart/chat/session.json');
  savePreferences(root,{appearance:{selectedId:'fox',animated:false}});
  savePreferences(root,{fab:{w:360,h:420}});
  assert.equal(readPreferences(root).appearance.animated,false);
  assert.equal(readPreferences(root).fab.w,360);
  assert.throws(()=>savePreferences(root,{appearance:{selectedId:'https://bad',animated:true}}));
  assert.equal(readPreferences(root).appearance.selectedId,'fox');
  console.log('PASS user data migration retains originals and newer files; configuration and merged preferences stay inside config/blend-heart');
} finally {assert.ok(root.startsWith(path.join(os.tmpdir(),'rongrong-storage-')));fs.rmSync(root,{recursive:true,force:true});}
