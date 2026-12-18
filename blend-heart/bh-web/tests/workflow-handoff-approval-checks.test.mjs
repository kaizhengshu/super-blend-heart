import test from 'node:test'
import assert from 'node:assert/strict'
import {createHandoffApprovalChecks,handoffProofScope} from '../src/workflows/run/handoffApprovalChecks.js'

const A={id:'file-A'},B={id:'file-B'}
const id=(run='run-a',node='node-a',attempt=3,phase='test',bindingKey='abc')=>handoffProofScope(run,node,{binding:{phase}},{attempt,phase,bindingKey})
test('current handoff read temporarily blocks approval without claiming an unsuccessful transport is missing',()=>{
 const facts=createHandoffApprovalChecks(),scope=id()
 const first=facts.begin(scope,A.id)
 assert.equal(facts.status(scope,[A]),'pending')
 first()
 assert.equal(facts.status(scope,[A]),'')
 facts.begin(scope,A.id)('unavailable')
 facts.begin(scope,A.id)()
 assert.equal(facts.status(scope,[A]),'unavailable')
 facts.begin(scope,A.id)('verified')
 assert.equal(facts.status(scope,[A]),'')
})
test('only exact scoped evidence frees its own check, never another node, attempt, phase or file',()=>{
 const facts=createHandoffApprovalChecks(),scope=id()
 facts.begin(scope,A.id)('unavailable')
 facts.begin(scope,B.id)('unavailable')
 facts.begin(scope,A.id)('verified')
 assert.equal(facts.status(scope,[A,B]),'unavailable')
 assert.equal(facts.status(scope,[A]),'')
 for(const different of [id('run-b'),id('run-a','node-b'),id('run-a','node-a',4),
  id('run-a','node-a',3,'review'),id('run-a','node-a',3,'test','def')])
  assert.equal(facts.status(different,[A,B]),'')
 const stale=facts.begin(scope,B.id)
 const latest=facts.begin(scope,B.id)
 latest('unavailable')
 stale('verified')
 assert.equal(facts.status(scope,[A,B]),'unavailable')
 facts.begin(scope,B.id)('verified')
 assert.equal(facts.status(scope,[A,B]),'')
})
