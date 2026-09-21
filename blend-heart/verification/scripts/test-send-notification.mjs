import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const script = fileURLToPath(new URL('../../skills/global/bh-send-notification/scripts/send-notification.mjs',import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(),'bh-notify-test-'));
const file = path.join(dir,'message.json');
let requests = 0;
let reject = false;
const keys = new Set();
const server = http.createServer(async(req,res)=>{
  requests++;
  assert.equal(req.url,'/api/v1/notifications');
  assert.equal(req.method,'POST');
  let text=''; for await(const chunk of req)text+=chunk;
  const message=JSON.parse(text);
  assert.equal(message.content,'真实结果：12 条');
  assert.equal(message.source.id,'bh-send-notification');
  const deduped=keys.has(message.dedupeKey); keys.add(message.dedupeKey);
  res.writeHead(reject?422:201,{'content-type':'application/json'});
  res.end(JSON.stringify(reject?{ok:false,error:'invalid_type'}:{ok:true,id:'msg-test',created:!deduped,deduped}));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url=`http://127.0.0.1:${server.address().port}`;
function run(){return new Promise((resolve,reject)=>{
  const child=spawn(process.execPath,[script,'--file',file,'--url',url],{windowsHide:true});
  let out='',err='';child.stdout.on('data',s=>out+=s);child.stderr.on('data',s=>err+=s);
  child.on('error',reject);child.on('close',code=>resolve({code,out,err}));
});}
try {
  fs.writeFileSync(file,'\uFEFF'+JSON.stringify({title:'归档完成',content:'真实结果：12 条',dedupeKey:'run-1'}));
  let r=await run();assert.equal(r.code,0);assert.equal(JSON.parse(r.out).created,true);
  r=await run();assert.equal(r.code,0);assert.equal(JSON.parse(r.out).deduped,true);
  reject=true;r=await run();assert.equal(r.code,1);assert.match(r.err,/invalid_type/);
  fs.writeFileSync(file,JSON.stringify({title:'缺少正文'}));r=await run();assert.equal(r.code,1);assert.equal(requests,3);
  fs.writeFileSync(file,JSON.stringify({title:'执行',content:'真实结果：12 条',metadata:{prompt:'run'}}));r=await run();assert.equal(r.code,1);assert.equal(requests,3);
  fs.writeFileSync(file,'{broken');r=await run();assert.equal(r.code,1);assert.equal(requests,3);
  console.log('PASS send-notification: Unicode/BOM, success receipt, dedupe, API rejection, invalid fields/JSON, ordinary-message boundary');
} finally {
  await new Promise(resolve=>server.close(resolve));
  fs.rmSync(dir,{recursive:true,force:true});
}
