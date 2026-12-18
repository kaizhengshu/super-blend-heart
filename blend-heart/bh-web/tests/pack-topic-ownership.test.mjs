import test from 'node:test'
import assert from 'node:assert/strict'
import {packTopicOwnership} from '../src/composables/packTopicOwnership.js'

const missionId='wf-'+'b'.repeat(32)
test('only normalized, trustworthy server ownership can produce a relative workflow route',()=>{
 assert.deepEqual(packTopicOwnership({workflow:{missionId,nodeId:'design.09'}}),
   {kind:'workflow',target:{path:'/flows/instances/'+missionId,query:{tab:'list',node:'design.09'}}})
 for(const value of [{missionId},{missionId,nodeId:'../../test'},{missionId:'https://example.invalid',nodeId:'good'}]){
   assert.deepEqual(packTopicOwnership({workflow:value}),{kind:'uncertain',target:null})
 }
 assert.equal(packTopicOwnership({workflow:{missionId,nodeId:'design'},contract:{workflow_node:'different'}}).kind,'uncertain')
 assert.equal(packTopicOwnership({contract:{workflow_id:missionId}}).kind,'uncertain')
 assert.equal(packTopicOwnership({workflow:null,contract:{task_id:'ordinary'}}).kind,'ordinary')
})
