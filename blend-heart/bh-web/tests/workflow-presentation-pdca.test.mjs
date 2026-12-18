import test from 'node:test'
import assert from 'node:assert/strict'
import {loopProgressLabel,stateText} from '../src/workflows/present.js'

test('rollback shows planned retest, not the last completed verification as the current result',()=>{
 const def={loop:{limit:2}}
 assert.equal(loopProgressLabel({round:1,nextRound:2,status:'pending'},def),'待复验 2 / 2 轮')
 assert.equal(loopProgressLabel({round:2,status:'running'},def),'验收 2 / 2 轮')
 assert.equal(loopProgressLabel({round:2,status:'done',limit:3},def),'验收 2 / 3 轮')
})
test('only evidence-question has the specific pending-evidence label',()=>{
 assert.equal(stateText({status:'review',review:'question',receipt:{reasonCode:'evidence_pending'}}),'证据待核对')
 assert.equal(stateText({status:'review',review:'question',receipt:{outcome:'question'}}),'待回答')
})
