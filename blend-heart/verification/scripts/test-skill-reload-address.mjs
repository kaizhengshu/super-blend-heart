import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {reloadOpencodeInstance} from '../../.opencode/lib/bh-route-lib.js';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'bh-reload-address-'));
fs.mkdirSync(path.join(root,'.opencode'));
fs.writeFileSync(path.join(root,'.opencode/bh-server-base.txt'),'http://127.0.0.1:1');
const oldFetch=globalThis.fetch, previous=process.env.BH_OPENCODE_SERVER_URL;
try {
 const seen=[];
 globalThis.fetch=async url=>{seen.push(String(url));return new Response('true',{headers:{'content-type':'application/json'}});};
 process.env.BH_OPENCODE_SERVER_URL='http://127.0.0.1:12345';
 assert.equal((await reloadOpencodeInstance({}, {directory:root,serverUrl:'http://127.0.0.1:4096'})).ok,true);
 assert.ok(seen[0].startsWith('http://127.0.0.1:12345/instance/dispose'));
 delete process.env.BH_OPENCODE_SERVER_URL;
 seen.length=0;
 await reloadOpencodeInstance({}, {directory:root,serverUrl:'http://127.0.0.1:12346'});
 assert.ok(seen[0].startsWith('http://127.0.0.1:12346/'));
 globalThis.fetch=async()=>{throw Error('unreachable');};
 assert.equal((await reloadOpencodeInstance({instance:{dispose:async()=>({error:{message:'denied'}})}},{directory:root})).ok,false);
 console.log('PASS current host URL takes precedence; SDK errors cannot report reload success');
} finally {
 globalThis.fetch=oldFetch;
 if(previous===undefined)delete process.env.BH_OPENCODE_SERVER_URL;else process.env.BH_OPENCODE_SERVER_URL=previous;
 fs.rmSync(root,{recursive:true,force:true});
}
