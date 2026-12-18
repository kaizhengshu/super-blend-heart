import test from 'node:test'
import assert from 'node:assert/strict'
import {cpSync,existsSync,mkdirSync,readFileSync,writeFileSync,readdirSync,symlinkSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {request} from 'node:http'
import {gunzipSync,gzipSync} from 'node:zlib'
import {isolatedConsole} from './helpers/isolated-console.mjs'
test('real isolated BH HTTP: immutable asset variants, old dist, and strict exclusions',async t=>{
 const host=await isolatedConsole(t)
 const dist=join(host.root,'bh-web','dist')
 const realBuild=process.env.BH_STATIC_COMPRESSED_DIST
 if(realBuild)cpSync(realBuild,dist,{recursive:true})
 else{
  mkdirSync(join(dist,'assets'),{recursive:true})
  writeFileSync(join(dist,'index.html'),'<html><body>synthetic local shell</body></html>')
  for(const ext of ['js','css']){
   const name=join(dist,'assets','demo-aBcDeFgH.'+ext)
   const code=(ext==='js'?'// unchanged public source\n':'/* unchanged public stylesheet */\n').repeat(180)
   writeFileSync(name,code)
   writeFileSync(name+'.gz',gzipSync(code))
  }
 }
 function get(path,encoding,extra={}){
  return new Promise((ok,no)=>request(host.url+path,{headers:{...extra,...(encoding==null?{}:{'Accept-Encoding':encoding})}},res=>{
   const chunks=[];res.on('data',v=>chunks.push(v));res.on('end',()=>ok({s:res.statusCode,h:res.headers,b:Buffer.concat(chunks)}))
  }).on('error',no).end())
 }
 const dir=join(dist,'assets')
 const names=readdirSync(dir).filter(x=>x.endsWith('.gz')).map(x=>x.slice(0,-3))
 for(const name of names) assert.ok(gunzipSync(readFileSync(join(dir,name+'.gz'))).equals(readFileSync(join(dir,name))),name)
 assert.ok(names.some(x=>x.endsWith('.css'))&&names.some(x=>x.endsWith('.js')))
 for(const suffix of ['.js','.css']){
 const name=names.find(x=>x.endsWith(suffix)), url='/assets/'+name
 const raw=await get(url), zipped=await get(url,'br, gzip')
 assert.equal(raw.s,200);assert.equal(zipped.s,200)
 assert.equal(zipped.h['content-encoding'],'gzip');assert.equal(raw.h['content-encoding'],undefined)
 assert.equal(raw.h.vary,'Accept-Encoding');assert.equal(zipped.h.vary,'Accept-Encoding')
 assert.match(zipped.h['cache-control'],/immutable/)
 assert.equal(zipped.h['content-type'],raw.h['content-type'])
 assert.equal(Number(zipped.h['content-length']),zipped.b.length)
 assert.ok(zipped.b.length<raw.b.length)
 assert.deepEqual(gunzipSync(zipped.b),raw.b)
 assert.deepEqual(raw.b,readFileSync(join(dir,name)))
 assert.notEqual(raw.h.etag,zipped.h.etag)
 for(const accept of ['gzip;q=0, *;q=1','gzip;q=0.5, identity;q=1','br','gzip;q=0, gzip','gzip;q=2']){
  const res=await get(url,accept);assert.equal(res.h['content-encoding'],undefined);assert.equal(res.s,200)
 }
 assert.equal((await get(url,'*;q=1')).h['content-encoding'],'gzip')
 assert.equal((await get(url,'gzip;q=0.5, identity;q=0')).h['content-encoding'],'gzip')
 assert.equal((await get(url,'gzip;q=0, identity;q=0')).s,406)
 const same=await get(url,'gzip',{'If-None-Match':'"wrong", '+zipped.h.etag.slice(2)})
 assert.equal(same.s,304);assert.equal(same.h.etag,zipped.h.etag);assert.equal(same.h.vary,'Accept-Encoding');assert.equal(same.b.length,0)
 assert.equal((await get(url,'gzip',{'If-None-Match':raw.h.etag})).s,200)
 assert.equal((await get(url,'gzip',{'If-Modified-Since':raw.h['last-modified']})).s,200)
 assert.equal((await get(url,'identity',{'If-None-Match':raw.h.etag})).s,304)
 assert.equal((await get(url+'.gz','gzip')).s,404)
 const old=join(dir,name+'.gz');assert.ok(existsSync(old));unlinkSync(old)
 // A sidecar is a regular build artifact, not a link to a different file.
 if(process.platform!=='win32'){
  const other=old+'.fixture';writeFileSync(other,zipped.b);symlinkSync(other,old)
  const linked=await get(url,'gzip')
  assert.equal(linked.h['content-encoding'],undefined)
  assert.deepEqual(linked.b,raw.b)
  unlinkSync(old);unlinkSync(other)
 }
 const legacy=await get(url,'gzip')
 assert.equal(legacy.s,200);assert.equal(legacy.h['content-encoding'],undefined);assert.deepEqual(legacy.b,raw.b)
 }
 const {template}=await host.api('/templates',{template:{name:'隔离核查',steps:[{nodes:[
 {id:'doc',kind:'script',scriptId:'input-index',name:'核对研发资料',expected:'固定候选.md'}
 ]}]}})
 const plan={source:template.source,templateId:template.id,digest:template.digest,inputs:{title:'隔离核查',requirement:'合成资料'}}
 const {token}=await host.api('/preview',plan)
 let {run}=await host.api('/runs',{...plan,token,requestKey:'gzip-test-user-artifact'})
 for(let i=0;i<5&&run.status==='running';i++)({run}=await host.api('/runs/'+run.id+'/tick',{}))
 assert.equal(run.status,'done')
 const artifact='/api/v1/workflows/runs/'+run.id+'/artifacts/'+run.nodes.doc.receipt.artifacts[0].digest
 for(const path of ['/','/index.html','/flows/instances/'+run.id+'/document','/api/v1/notifications/unread-count',artifact]){
 const res=await get(path,'gzip')
 assert.equal(res.s,200); assert.equal(res.h['content-encoding'],undefined);assert.equal(res.h.vary,undefined)
 }
 for(const name of ['plain.js','private-hash45678.txt','document-aBcDeFgH.html']){
 writeFileSync(join(dir,name),'uncompressed synthetic content')
 writeFileSync(join(dir,name+'.gz'),'not a public generated sidecar')
 const res=await get('/assets/'+name,'gzip')
 assert.equal(res.s,200);assert.equal(res.h['content-encoding'],undefined);assert.equal(res.h.vary,undefined)
 }
})
