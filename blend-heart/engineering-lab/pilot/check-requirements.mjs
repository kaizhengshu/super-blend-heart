import assert from 'node:assert/strict'
import {randomUUID as id} from 'node:crypto'

export async function checkRequirements(app){
  const results=[]
  async function request(path,method='GET',body,admin=false){
    const r=await fetch(app.url+'/api'+path,{method,signal:AbortSignal.timeout(8000),
      headers:{...(body&&{'Content-Type':'application/json'}),...(admin&&{Authorization:'Bearer '+app.adminToken})},
      ...(body&&{body:JSON.stringify(body)})})
    const traceId=r.headers.get('x-trace-id')
    assert.ok(traceId,'actual HTTP trace missing')
    const trace=await fetch(app.url+'/api/traces/'+traceId,{signal:AbortSignal.timeout(8000)})
    assert.ok(trace.ok,'actual HTTP trace unreadable')
    const observed=await trace.json()
    assert.equal(observed.traceId,traceId)
    assert.ok(observed.events.every(event=>event.traceId===traceId))
    const result=await r.json()
    const display=path==='/lab/catalog'&&result.product?.variants?{productId:result.product.productId,
      count:result.product.variants.length,first:result.product.variants[0]?.sku,last:result.product.variants.at(-1)?.sku}:result
    results.push({path,method,http:r.status,traceId,events:observed.events,result:display})
    return {http:r.status,result}
  }
  function proof(from,through){
    assert.deepEqual([...new Set(results.slice(from,through).flatMap(x=>x.events.map(y=>y.layer)))].sort(),
      ['catalog','gateway','inventory','storefront'])
  }
  const cart=(lines)=>request('/cart-orders','POST',{idempotencyKey:id(),lines})
  const lifecycle=(type,data,admin=false)=>request('/lab/settlement','POST',{id:id(),type,...data},admin)
  const start={}
  start.P01=results.length
  const {result:matrix}=await request('/lab/catalog')
  assert.equal(matrix.product.variants.length,250)
  const select={color:'color-10',switches:'switch-5',layout:'layout-5'}
  const {result:chosen}=await request('/lab/catalog/resolve','POST',{selection:select})
  assert.equal(chosen.variant.sku,'keyboard-10-5-5')
  const sku=chosen.variant.sku
  assert.equal((await request('/lab/sku/'+sku,'PATCH',{expectedRevision:1,channels:[]},true)).http,200)
  assert.equal((await cart([{sku,quantity:1,revision:1}])).result.code,'SKU_UNPUBLISHED')
  assert.equal((await request('/lab/sku/'+sku,'PATCH',{expectedRevision:2,channels:['web']},true)).http,200)
  const inStock=await request('/lab/sku/'+sku)
  assert.equal(inStock.result.variant.available,3)
  start.P02=results.length;proof(start.P01,start.P02)
  const {result:before}=await request('/products/keyboard')
  const oldSale=await cart([{sku:'keyboard',quantity:1,revision:before.revision}])
  assert.equal(oldSale.result.order.totalCents,before.unitPriceCents)
  const adminPrice=await request('/products/keyboard','PATCH',{revision:before.revision,unitPriceCents:before.unitPriceCents-1000},true)
  assert.equal(adminPrice.http,200)
  assert.equal((await cart([{sku:'keyboard',quantity:1,revision:before.revision}])).result.code,'CART_PRODUCT_VERSION_CHANGED')
  const same=await request('/cart-orders/'+oldSale.result.order.id)
  assert.equal(same.result.order.totalCents,before.unitPriceCents)
  await request('/cart-orders/'+oldSale.result.order.id,'DELETE')
  start.P04=results.length;proof(start.P02,start.P04)
  const a=id()
  assert.equal((await lifecycle('place',{orderId:a,quantity:1})).result.order.reserved,true)
  assert.equal((await lifecycle('place',{orderId:id(),quantity:1})).result.code,'STOCK_INSUFFICIENT')
  await lifecycle('cancel',{orderId:a})
  assert.equal((await lifecycle('rule',{rule:{version:'pay-branch',mode:'deduct-on-payment',ttlMs:120000}},true)).result.code,'RULE_CHANGED')
  const b=id(),c=id()
  assert.equal((await lifecycle('place',{orderId:b,quantity:1})).result.order.reserved,false)
  await lifecycle('place',{orderId:c,quantity:1})
  assert.equal((await lifecycle('payment',{orderId:b,paymentId:id()},true)).result.order.status,'paid')
  assert.equal((await lifecycle('payment',{orderId:c,paymentId:id()},true)).result.compensation.reason,'PAID_WITHOUT_AVAILABLE_STOCK')
  start.P05=results.length;proof(start.P04,start.P05)
  const bundle=await request('/lab/bundle')
  assert.ok(bundle.result.available>=1)
  const bought=await cart([{sku:'desk-kit',quantity:1,revision:bundle.result.bundle.revision}])
  assert.equal(bought.http,201)
  assert.equal(bought.result.order.bundleSnapshots[0].bomVersion,1)
  assert.equal((await request('/lab/bundle','PATCH',{expectedVersion:1,components:[{sku:'mug',quantity:3}]},true)).http,200)
  assert.equal((await request('/cart-orders/'+bought.result.order.id,'DELETE')).result.order.state,'released')
  assert.equal((await request('/products/mug')).result.available,4)
  start.P06=results.length;proof(start.P05,start.P06)
  const items=[{sku:'regional-keyboard',quantity:1},{sku:'regional-mug',quantity:1}]
  const quote=(city,allowSplit)=>request('/lab/delivery/quote','POST',{city,items,allowSplit})
  assert.equal((await quote('remote-city',true)).result.code,'REGION_UNCOVERED')
  assert.equal((await quote('split-city',false)).result.code,'WAREHOUSE_SPLIT_REQUIRED')
  const {result:{plan}}=await quote('split-city',true)
  assert.equal(plan.packages.length,2);assert.equal(plan.etaDays,3)
  const reservationId=id()
  const saved=await request('/lab/delivery/orders','POST',{id:reservationId,plan})
  assert.equal(saved.result.reservation.plan.label,plan.label)
  assert.ok((await request('/lab/delivery/orders/'+reservationId,'DELETE')).result.ok)
  proof(start.P06,results.length)
  return {gate:'隔离制品高级四层验收',results,requirements:Object.keys(start)}
}
