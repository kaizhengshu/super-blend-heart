import {test} from 'node:test'
import assert from 'node:assert/strict'
import {silentDelivery} from '../../tools/bh-console-api/workflows/silent-delivery.mjs'

test('silent pack requires exact stable output and no child session',async()=>{
  const record={sessionId:'s'}
  const data={node:{kind:'pack',expected:'report.md'},binding:{key:'k'},run:{executionPolicy:{outputVersion:2}}}
  const file={name:'docs/report.md',content:'actual',digest:'a'}
  const read=(now,children=[])=>silentDelivery(record,data,{get:async()=>children},()=>({entries:[file],omitted:[]}),now)
  assert.equal(await read(10,[{}]),null)
  record.fileProbe=(await read(20)).fileProbe
  file.digest='b'
  const changed=await read(6000)
  assert.equal(changed.status,'running')
  record.fileProbe=changed.fileProbe
  assert.equal((await read(7000)).status,'running')
  assert.equal((await read(12000)).workflowReport.documents[0].content,'actual')
  file.name='other.md'
  assert.equal(await read(15000),null)
})
