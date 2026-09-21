import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordEvent, dailySummary } from './bh-observability-lib.mjs';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'bh-obs-')); recordEvent(root,{type:'run',packId:'p',templateId:'t',status:'success',outputs:3,durationMs:9}); const s=dailySummary(root,new Date().toISOString().slice(0,10)); assert.equal(s.events,1); assert.equal(s.byPack.p,1); assert.equal(s.outputs,3); console.log('observability ok');
