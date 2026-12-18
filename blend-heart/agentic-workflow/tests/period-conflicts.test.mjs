import {test} from 'node:test'
import assert from 'node:assert/strict'
import {periodConflict,resourcesFor} from '../../.opencode/lib/bh-period-conflicts.js'

test('pending review holds its topic, session and systems but frees unrelated work',()=>{
  const run={jobId:'a',status:'pending_supervisor',topicId:'x',resources:resourcesFor({sessionId:'s',systemIds:['billing']})}
  const check=(job,topic)=>periodConflict({id:'a',...job},topic,[run])
  assert.equal(check({}),null)
  assert.equal(check({dependsOnPrevious:true}),'skipped_dependency')
  assert.equal(check({id:'b'},'x'),'skipped_topic_busy')
  assert.equal(check({sessionId:'s'}),'skipped_resource_busy')
  assert.equal(check({id:'b',systemIds:['billing']}),'skipped_resource_busy')
  run.status='running'
  assert.equal(check({}),'skipped_overlap')
  run.status='success'
  assert.equal(check({sessionId:'s'},'x'),null)
})
