import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'

export async function checkStorefront(url,{cart=false}={}){
  const events=[]
  const send=async(path,method='GET',data)=>{
    const r=await fetch(url+path,{method,...(data&&{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}),signal:AbortSignal.timeout(5000)})
    const trace=r.headers.get('x-trace-id');assert.ok(trace)
    const inspect=await fetch(url+'/api/traces/'+trace,{signal:AbortSignal.timeout(5000)})
    assert.ok(inspect.ok); const record=await inspect.json()
    assert.equal(record.traceId,trace)
    assert.deepEqual([...new Set(record.events.map(e=>e.layer))].sort(),['catalog','gateway','inventory','storefront'])
    const body=await r.json()
    events.push({path,method,http:r.status,traceId:trace,record,body})
    return {body,status:r.status}
  }
  const before=await send('/api/products/keyboard')
  assert.equal(before.status,200)
  const orderInput={sku:'keyboard',quantity:1,idempotencyKey:randomUUID(),revision:before.body.revision}
  const created=await send('/api/orders','POST',orderInput)
  assert.equal(created.status,201)
  assert.equal(created.body.order.state,'reserved')
  assert.equal(created.body.order.unitPriceCents,before.body.unitPriceCents)
  const retry=await send('/api/orders','POST',orderInput)
  assert.equal(retry.status,200);assert.equal(retry.body.order.id,created.body.order.id);assert.equal(retry.body.replayed,true)
  const released=await send('/api/orders/'+created.body.order.id,'DELETE')
  assert.equal(released.status,200)
  assert.equal(released.body.order.state,'released')
  const after=await send('/api/products/keyboard')
  assert.equal(after.body.available,before.body.available)
  if(cart){
    const mug=await send('/api/products/mug')
    const order=(qty)=>({idempotencyKey:randomUUID(),lines:[
      {sku:'keyboard',quantity:1,revision:after.body.revision},{sku:'mug',quantity:qty,revision:mug.body.revision}]})
    const rejected=await send('/api/cart-orders','POST',order(mug.body.available+1))
    assert.equal(rejected.body.code,'CART_OUT_OF_STOCK')
    assert.equal((await send('/api/products/keyboard')).body.available,before.body.available,'缺货拒绝不得占用其他行')
    const requested=order(1)
    const accepted=await send('/api/cart-orders','POST',requested)
    assert.equal(accepted.status,201)
    assert.equal(accepted.body.order.lines.length,2)
    const same=await send('/api/cart-orders','POST',requested)
    assert.equal(same.body.order.id,accepted.body.order.id)
    const gone=await send('/api/cart-orders/'+accepted.body.order.id,'DELETE')
    assert.equal(gone.body.order.state,'released')
    assert.equal((await send('/api/products/mug')).body.available,mug.body.available)
  }
  return {pass:true,events}
}
