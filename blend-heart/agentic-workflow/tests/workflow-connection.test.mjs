import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {probeOpencodeHttp} from '../../tools/bh-batch-runner/opencode-probe-lib.mjs'

test('控制台、调度与节点并发探测合用一次模型检测，模型不可用时保留宿主存活信息',async t=>{
  let checks=0
  const server=createServer((req,res)=>{
    req.resume()
    res.setHeader('Content-Type','application/json')
    if(req.method==='GET')return res.end(JSON.stringify({healthy:true,version:'test'}))
    if(req.url==='/session')return res.end('{"id":"ses_probe"}')
    checks++
    res.statusCode=503
    res.end('{}')
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  const url='http://127.0.0.1:'+server.address().port
  const probe=()=>probeOpencodeHttp(url,{verifyModel:true,modelCacheMs:60000})
  const results=await Promise.all([probe(),probe(),probe()])
  assert.equal(checks,1)
  for(const result of results){
    assert.equal(result.ok,false)
    assert.equal(result.hostReady,true)
    assert.equal(result.modelVerified,false)
  }
  await probe()
  assert.equal(checks,1)
  const health=await probeOpencodeHttp(url)
  assert.equal(health.ok,true)
  assert.equal(health.modelVerified,undefined)
})
