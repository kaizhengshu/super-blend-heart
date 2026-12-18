import test from 'node:test'
import assert from 'node:assert/strict'
import {createRunListReader} from '../src/workflows/lists/loadRunList.js'

const marker1='1'.repeat(64),marker2='2'.repeat(64)
const old={version:marker1,runs:[{status:'running'}]}
const latest={version:marker2,runs:[{status:'done'}]}
test('resend only when summary actually changes; empty and unavailable remain part of the snapshot',async()=>{
 const seen=[]
 const responses=[old,{version:marker1,unchanged:true},latest,{version:marker2,unchanged:true}]
 const small=createRunListReader(async(_,version)=>{seen.push(version);return responses.shift()})
 assert.equal(await small(),old)
 assert.equal(await small(),old)
 assert.equal(await small(),latest)
 assert.equal(await small(),latest)
 assert.deepEqual(seen,[undefined,marker1,marker1,marker2])
})
test('a cancelled slow response cannot restore an older overview after a faster refresh',async()=>{
 let release
 const delay=new Promise(r=>{release=r})
 let calls=0
 const small=createRunListReader(()=>[old,delay,latest,{version:marker2,unchanged:true}][calls++])
 await small()
 const earlier=new AbortController()
 const late=small(earlier.signal)
 earlier.abort()
 assert.equal(await small(),latest)
 release(old)
 await late
 assert.equal(await small(),latest)
})
test('a missing base or mismatched version forces a fresh full request instead of false empty',async()=>{
 const keys=[],responses=[{version:marker1,unchanged:true},{runs:[]},old,{version:marker2,unchanged:true},latest]
 const small=createRunListReader(async(_,version)=>{keys.push(version);return responses.shift()})
 await assert.rejects(small(),/重新刷新/)
 assert.deepEqual(await small(),{runs:[]},'compatible with an older server without tokens')
 assert.equal(await small(),old)
 await assert.rejects(small(),/重新刷新/)
 assert.equal(await small(),latest)
 assert.deepEqual(keys,[undefined,undefined,undefined,marker1,undefined])
})
