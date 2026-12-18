import {test} from 'node:test'
import assert from 'node:assert/strict'
import {publicationState} from '../../tools/bh-batch-runner/publication.mjs'
const success = Object.freeze({status:'success'})
for (const [name,result,delivery,job,reason] of [
  ['legacy',success,{ok:true},{},undefined],
  ['no delivery',success,{ok:true,skipped:true},{},undefined],
  ['waiting',{status:'needs_user'},{ok:true},{},'execution'],
  ['write error',success,{ok:false},{},'delivery'],
  ['missing receipt',success,null,{},'delivery'],
  ['unchecked supervisor',success,{ok:true},{supervisor:{enabled:true}},'supervisor'],
  ['missing evidence',{...success,handoff:{status:'missing'}},{ok:true},{},'handoff'],
  ['acceptance blocked',{...success,acceptance:{status:'unknown'}},{ok:true},{},'acceptance'],
  ['passed',{...success,acceptance:{status:'passed'}},{ok:true},{},undefined],
]) test(name,()=>assert.deepEqual(publicationState(result,delivery,job),reason?{ready:false,reason}:{ready:true}))
