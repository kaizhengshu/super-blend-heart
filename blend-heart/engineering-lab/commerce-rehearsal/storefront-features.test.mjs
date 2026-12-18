import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {startStorefrontChain} from './storefront-chain.mjs'
const id=()=>randomUUID()
async function request(app,path,method='GET',body,admin=false){
  const r=await fetch(app.url+'/api'+path,{method,headers:{
    ...(body&&{'content-type':'application/json'}),
    ...(admin&&{authorization:'Bearer '+app.adminToken}),
  },...(body&&{body:JSON.stringify(body)})})
  const traceId=r.headers.get('x-trace-id')
  const result=await r.json()
  return {status:r.status,result,traceId}
}
async function layers(app,traceId){
  const t=await request(app,'/traces/'+traceId)
  return [...new Set(t.result.events.map(e=>e.layer))].sort()
}
const all=['catalog','gateway','inventory','storefront']
const regularStock=async(app,sku)=>(await request(app,'/products/'+sku)).result.available
const cart=(app,lines,key=id())=>request(app,'/cart-orders','POST',{lines,idempotencyKey:key})
const demo={color:'color-10',switches:'switch-5',layout:'layout-5'}
test('P01 storefront exact SKU, 250 combinations, stale publication denied and isolated inventory',async t=>{
 const s=await startStorefrontChain();t.after(s.close)
 const page=await fetch(s.url+'/lab');assert.equal(page.status,200)
 assert.match(await page.text(),/选择商品规格/)
 const index=await request(s,'/lab/catalog');assert.equal(index.result.product.variants.length,250)
 const {result:{variant},traceId}=await request(s,'/lab/catalog/resolve','POST',{selection:demo})
 assert.equal(variant.sku,'keyboard-10-5-5');assert.equal(variant.available,3)
 assert.deepEqual(await layers(s,traceId),all)
 assert.equal((await request(s,'/lab/catalog/resolve','POST',{selection:{...demo,color:'invalid-color'}})).status,404)
 assert.equal((await request(s,'/lab/sku/'+variant.sku,'PATCH',{expectedRevision:1,channels:[]})).status,403)
 const reserved=await cart(s,[{sku:variant.sku,quantity:3,revision:variant.revision}])
 assert.equal(reserved.status,201);assert.deepEqual(await layers(s,reserved.traceId),all)
 assert.equal((await request(s,'/lab/sku/'+variant.sku)).result.variant.available,0)
 assert.equal(await regularStock(s,'keyboard'),3)
 assert.equal((await request(s,'/lab/sku/'+variant.sku,'PATCH',{expectedRevision:1,channels:['app']},true)).status,200)
 assert.equal((await request(s,'/lab/catalog/resolve','POST',{selection:demo,channel:'web'})).result.code,'SKU_UNPUBLISHED')
 assert.equal((await request(s,'/lab/catalog/resolve','POST',{selection:demo,channel:'app'})).result.variant.sku,variant.sku)
 assert.equal((await cart(s,[{sku:variant.sku,quantity:1,revision:variant.revision}])).result.code,'SKU_UNPUBLISHED')
 const cancelled=await request(s,'/cart-orders/'+reserved.result.order.id,'DELETE')
 assert.equal(cancelled.result.order.state,'released')
})
test('P04 authenticated synthetic rule/payment, stock never goes below zero, evidence survives restart',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'bh-settlement-http-')); let now=60000
 let s=await startStorefrontChain({clock:()=>now,stateFile:join(dir,'chain.sqlite')})
 t.after(async()=>{await s.close();await rm(dir,{recursive:true,force:true})})
 const send=(type,args,admin=false,key=id())=>request(s,'/lab/settlement','POST',{type,id:key,...args},admin)
 const first=id()
 const a=await send('place',{orderId:first,quantity:1})
 assert.equal(a.status,200);assert.equal(a.result.order.reserved,true)
 assert.deepEqual(await layers(s,a.traceId),all)
 assert.equal((await send('payment',{orderId:first,paymentId:id()})).status,403)
 assert.equal((await send('place',{orderId:id(),quantity:1})).result.code,'STOCK_INSUFFICIENT')
 assert.equal((await send('cancel',{orderId:first})).result.order.status,'cancelled')
 assert.equal((await send('rule',{rule:{version:'pay-v2',mode:'deduct-on-payment',ttlMs:60000}},true)).result.code,'RULE_CHANGED')
 const b=id(),c=id();
 for(const orderId of [b,c])assert.equal((await send('place',{orderId,quantity:1})).result.order.reserved,false)
 const paymentId=id(), eventId=id()
 const paid=await send('payment',{orderId:b,paymentId},true,eventId)
 assert.equal(paid.result.order.status,'paid')
 const rest=await send('payment',{orderId:c,paymentId:id()},true)
 assert.equal(rest.result.compensation.reason,'PAID_WITHOUT_AVAILABLE_STOCK')
 now+=100
 await s.close();s=await startStorefrontChain({clock:()=>now,stateFile:join(dir,'chain.sqlite')})
 const replay=await send('payment',{orderId:b,paymentId},true,eventId)
 assert.equal(replay.result.order.status,'paid')
 assert.equal(replay.result.idempotent,true)
 const stock=(await request(s,'/lab/settlement/stock')).result.stock
 assert.equal(stock.onHand,0);assert.equal(stock.reserved,0)
})
test('P05 bundle takes the same component inventory as single purchases and cancels frozen BOM',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'bh-bundle-http-'))
 let s=await startStorefrontChain({stateFile:join(dir,'chain.sqlite')})
 t.after(async()=>{await s.close();await rm(dir,{recursive:true,force:true})})
 const quote=await request(s,'/lab/bundle')
 assert.equal(quote.result.available,2)
 const full=await cart(s,[{sku:'desk-kit',quantity:2,revision:1}])
 assert.equal(full.status,201,JSON.stringify(full.result));assert.deepEqual(await layers(s,full.traceId),all)
 assert.equal(await regularStock(s,'keyboard'),1);assert.equal(await regularStock(s,'mug'),0)
 assert.equal((await cart(s,[{sku:'mug',quantity:1,revision:1}])).status,409)
 assert.equal((await request(s,'/lab/bundle','PATCH',{expectedVersion:1,components:[{sku:'mug',quantity:3}]},true)).status,200)
 await s.close();s=await startStorefrontChain({stateFile:join(dir,'chain.sqlite')})
 assert.equal((await request(s,'/lab/bundle')).result.bundle.revision,2)
 const cancelled=await request(s,'/cart-orders/'+full.result.order.id,'DELETE')
 assert.equal(cancelled.result.order.state,'released')
 assert.equal(await regularStock(s,'keyboard'),3);assert.equal(await regularStock(s,'mug'),4)
})
test('P06 validates delivery, requires explicit split, freezes ETA and releases original warehouses after restart',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'bh-region-http-'))
 let s=await startStorefrontChain({stateFile:join(dir,'chain.sqlite')})
 t.after(async()=>{await s.close();await rm(dir,{recursive:true,force:true})})
 const items=[{sku:'regional-keyboard',quantity:1},{sku:'regional-mug',quantity:1}]
 const quote=(city,allowSplit=true)=>request(s,'/lab/delivery/quote','POST',{city,items,allowSplit})
 assert.equal((await quote('remote-city')).result.code,'REGION_UNCOVERED')
 assert.equal((await quote('south-city')).result.code,'REGION_OUT_OF_STOCK')
 assert.equal((await quote('split-city',false)).result.code,'WAREHOUSE_SPLIT_REQUIRED')
 const inOne=(await quote('north-city')).result.plan;assert.equal(inOne.packages.length,1)
 const q=await quote('split-city');const plan=q.result.plan
 assert.deepEqual(await layers(s,q.traceId),all)
 assert.equal(plan.packages.length,2);assert.equal(plan.etaDays,3)
 const orderId=id()
 const send=(ref,p)=>request(s,'/lab/delivery/orders','POST',{id:ref,plan:p})
 assert.equal((await send(orderId,plan)).result.reservation.plan.label,plan.label)
 assert.equal((await send(id(),{...plan,etaDays:1})).status,409)
 await s.close();s=await startStorefrontChain({stateFile:join(dir,'chain.sqlite')})
 assert.equal((await send(orderId,plan)).result.replayed,true)
 const released=await request(s,'/lab/delivery/orders/'+orderId,'DELETE')
 assert.ok(released.result.ok)
 assert.equal((await quote('split-city')).result.plan.label,plan.label)
 assert.equal(await regularStock(s,'keyboard'),3)
})

test('P03/P05 exact 100-order burst, 20 units and competing bundle/single allocation',async t=>{
 const s=await startStorefrontChain({seedStock:{keyboard:20,mug:4}});t.after(s.close)
 const burst=await Promise.all(Array.from({length:100},()=>cart(s,[{sku:'keyboard',quantity:1,revision:1}])))
 const winners=burst.filter(x=>x.status===201)
 assert.equal(winners.length,20)
 assert.equal(burst.filter(x=>x.result.code==='CART_OUT_OF_STOCK').length,80)
 assert.equal(await regularStock(s,'keyboard'),0)
 // A second SKU must not move on failed combined orders.
 const bad=await cart(s,[{sku:'keyboard',quantity:1,revision:1},{sku:'mug',quantity:1,revision:1}])
 assert.equal(bad.result.code,'CART_OUT_OF_STOCK')
 assert.equal(await regularStock(s,'mug'),4)
 const isolated=await startStorefrontChain({seedStock:{keyboard:5,mug:4}});t.after(isolated.close)
 const swap=await request(isolated,'/lab/bundle','PATCH',
   {expectedVersion:1,components:[{sku:'keyboard',quantity:2},{sku:'mug',quantity:1}]},true)
 assert.equal(swap.status,200)
 const quote=await request(isolated,'/lab/bundle')
 assert.equal(quote.result.available,2)
 const duo=await cart(isolated,[{sku:'desk-kit',quantity:2,revision:2}])
 assert.equal(duo.status,201)
 assert.equal(await regularStock(isolated,'keyboard'),1)
 assert.equal(await regularStock(isolated,'mug'),2)
 await request(isolated,'/cart-orders/'+duo.result.order.id,'DELETE')
 const concurrent=await Promise.all([cart(isolated,[{sku:'desk-kit',quantity:2,revision:2}]),
   cart(isolated,[{sku:'keyboard',quantity:2,revision:1}])])
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[201,409])
 const success=concurrent.find(r=>r.status===201).result.order
 assert.equal(await regularStock(isolated,'keyboard'),success.bundleSnapshots?1:3)
 assert.equal(await regularStock(isolated,'mug'),success.bundleSnapshots?2:4)
 assert.equal((await request(isolated,'/lab/bundle','PATCH',{expectedVersion:2,components:[{sku:'desk-kit',quantity:1}]},true)).status,422)
})

test('P02 altered client price and same key with altered revision cannot create a new order',async t=>{
 const app=await startStorefrontChain();t.after(app.close)
 const altered=await request(app,'/orders','POST',{sku:'keyboard',quantity:1,revision:1,idempotencyKey:'price-neg-test-01',unitPriceCents:1})
 assert.equal(altered.status,422)
 assert.deepEqual(await layers(app,altered.traceId),['gateway','storefront'])
 assert.equal(await regularStock(app,'keyboard'),3)
 const requested={sku:'keyboard',quantity:1,revision:1,idempotencyKey:'price-version-001'}
 const placed=await request(app,'/orders','POST',requested)
 assert.equal(placed.status,201)
 await request(app,'/products/keyboard','PATCH',{revision:1,unitPriceCents:11999},true)
 const replay=await request(app,'/orders','POST',requested)
 assert.equal(replay.result.order.id,placed.result.order.id)
 assert.equal(replay.result.order.totalCents,12999)
 const conflicting=await request(app,'/orders','POST',{...requested,revision:2})
 assert.equal(conflicting.result.code,'IDEMPOTENCY_CONFLICT')
 assert.equal(await regularStock(app,'keyboard'),2)
})
