import test from 'node:test'
import assert from 'node:assert/strict'
import {instanceListReturn} from '../src/workflows/run/instanceListReturn.js'

const path='/flows/instances'
test('recovers only filters for the preceding local instance list view',()=>{
 assert.deepEqual(instanceListReturn(path+'?q=%E4%B8%93%E9%A1%B9%20A&filter=finished&ignore=1'),{path,query:{q:'专项 A',filter:'finished'}})
 assert.deepEqual(instanceListReturn(path+'?tab=outputs&q=release&state=confirmed&filter=finished',['confirmed']),{path,query:{tab:'outputs',q:'release',state:'confirmed'}})
 assert.deepEqual(instanceListReturn(path+'?tab=jobs&q=trace&state=confirmed',['confirmed']),{path,query:{tab:'jobs',q:'trace'}})
 assert.deepEqual(instanceListReturn(path+'?q=a&q=b&filter=all'),{path})
 assert.deepEqual(instanceListReturn(path+'?page=3&filter=finished'),{path,query:{page:'3',filter:'finished'}})
 assert.deepEqual(instanceListReturn(path+'?page=bogus&page=3'),{path})
 assert.deepEqual(instanceListReturn(path+'?tab=outputs&page=3'),{path,query:{tab:'outputs'}})
 assert.deepEqual(instanceListReturn(path+'?tab=outputs&outputPage=3&state=confirmed',['confirmed']),{path,query:{tab:'outputs',state:'confirmed',outputPage:'3'}})
 assert.deepEqual(instanceListReturn(path+'?tab=outputs&outputPage=bogus&outputPage=3'),{path,query:{tab:'outputs'}})
 assert.deepEqual(instanceListReturn(path+'?tab=jobs&outputPage=3'),{path,query:{tab:'jobs'}})
})
test('falls back on direct or unrelated entry; no arbitrary target or unrecognized parameters',()=>{
 for(const input of [null,undefined,'/flows/instances/run?q=abc','https://other.test'+path+'?q=abc',
   '//other.test'+path+'?q=abc','/pack/topics/001',path+'?tab=legacy&q=raw',path+'?tab=outputs&state=bogus']){
   const expected=input===path+'?tab=outputs&state=bogus'?{path,query:{tab:'outputs'}}:{path}
   assert.deepEqual(instanceListReturn(input,['confirmed']),expected)
 }
})
