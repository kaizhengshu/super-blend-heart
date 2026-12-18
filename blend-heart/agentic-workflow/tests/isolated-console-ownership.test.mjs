import assert from 'node:assert/strict'
import test from 'node:test'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {startConsole} from './helpers/isolated-console.mjs'

test('isolated helper never accepts a foreign HTTP 200 at an occupied port',async t=>{
  let requests=0
  const neighbor=createServer((req,res)=>{requests++;res.end('{"foreign":true}')})
  neighbor.listen(0,'127.0.0.1')
  await once(neighbor,'listening')
  t.after(()=>new Promise(resolve=>neighbor.close(resolve)))
  const root=await mkdtemp(join(tmpdir(),'bh-console-owner-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const service=join(root,'tools/bh-console-api')
  await mkdir(service,{recursive:true});await mkdir(join(root,'control/batch'),{recursive:true})
  await writeFile(join(service,'index.mjs'),`
    import {createServer} from 'node:http'
    import {existsSync,writeFileSync} from 'node:fs'
    const port=Number(process.argv.at(-1))
    if(process.env.FORCE_FIRST_COLLISION==='yes'&&!existsSync('attempted')){
      writeFileSync('attempted','yes')
      await new Promise(resolve=>createServer().listen(port,resolve))
    }
    createServer((req,res)=>res.end('{"foreign":false}')).listen(port,()=>{
      writeFileSync('control/batch/console-api.pid',String(process.pid))
      console.log('server listening on http://127.0.0.1:'+port)
    })
  `)
  const run=async(port,env)=>{
    const instance=await startConsole({root,home:join(root,'home'),port,env})
    try{return await instance.http('/api/v1/notifications/unread-count')}
    finally{await instance.stop()}
  }
  await assert.rejects(()=>run(neighbor.address().port),/EADDRINUSE/)
  assert.equal(requests,0,'startup touched a foreign listener')
  assert.deepEqual(await run(undefined,{FORCE_FIRST_COLLISION:'yes'}),{foreign:false})
})
