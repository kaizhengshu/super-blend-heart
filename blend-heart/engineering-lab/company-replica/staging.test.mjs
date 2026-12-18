import assert from 'node:assert/strict'
import test from 'node:test'
import {pathToFileURL} from 'node:url'
const {computeQuote,startStaging}=await import(process.env.BH_VERIFIED_STAGING_SOURCE?
  pathToFileURL(process.env.BH_VERIFIED_STAGING_SOURCE):new URL('./staging-app.mjs',import.meta.url))
import {inspectPom} from './quality.mjs'

test('pure money rules: floor, minimum and both caps',()=>{
  const promo={minimumCents:5000,percentOff:10,capCents:1500}
  assert.deepEqual(computeQuote(4999,promo),{minimumCents:5000})
  assert.deepEqual(computeQuote(5198,promo),{subtotalCents:5198,discountCents:519,totalCents:4679})
  assert.equal(computeQuote(25998,{...promo,capCents:1000}).discountCents,1000)
  assert.equal(computeQuote(25998,promo).discountCents,1500)
})
test('actual SQLite trace and HTTP return stay with same build',async t=>{
  const log=[], build='b'.repeat(64),trace='12c1a811-380c-4bf1-8faf-b4b0eacec027'
  const staging=await startStaging({build,cap:1500,log:row=>log.push(row)})
  t.after(()=>staging.close())
  const call=async(path,payload,typed='application/json',requestBuild=build,raw=false)=>{
    const res=await fetch(staging.url+path,{method:'POST',headers:{'content-type':typed,'x-build':requestBuild,'x-trace-id':trace},
      body:raw?payload:JSON.stringify(payload)})
    assert.equal(res.headers.get('x-build'),build)
    assert.equal(res.headers.get('x-trace-id'),trace)
    return {status:res.status,body:await res.json()}
  }
  assert.equal((await fetch(staging.url+'/healthz')).status,200)
  const product=await call('/api/products/lookup',{sku:'keyboard'})
  assert.deepEqual(product,{status:200,body:{sku:'keyboard',unitPriceCents:12999}})
  const quote=await call('/api/checkout/quote',{sku:product.body.sku,quantity:2,coupon:'SAVE10'})
  assert.equal(quote.body.discountCents,1500)
  assert.equal(log.filter(x=>x.kind==='sql').length,3)
  assert.ok(log.every(x=>x.traceId===trace&&x.build===build))
  assert.ok(log.filter(x=>x.kind==='sql').every(x=>x.query.includes('?')))
  assert.equal((await call('/api/checkout/quote',{sku:'mug',quantity:1,coupon:'SAVE10'})).status,422)
  assert.equal((await call('/api/checkout/quote',{sku:'keyboard',quantity:1,coupon:'BAD'})).status,422)
  assert.equal((await call('/api/checkout/quote',{sku:'keyboard',quantity:-1,coupon:'SAVE10'})).status,400)
  assert.equal((await call('/api/products/lookup',{sku:'bad'})).status,404)
  assert.equal((await call('/api/products/lookup',{sku:false})).status,400)
  assert.equal((await call('/api/products/lookup',{sku:'keyboard'},'text/plain')).status,415)
  assert.equal((await call('/api/products/lookup',{sku:'keyboard'},'application/json','other')).status,409)
  assert.equal((await call('/api/products/lookup','{','application/json',build,true)).status,400)
  assert.equal((await call('/api/products/lookup','{"sku":"'+'x'.repeat(17000)+'"}','application/json',build,true)).status,413)
})
test('Java version policy examples: rejects SNAPSHOT and missing versions',()=>{
  assert.equal(inspectPom('<version>1.0.0</version>').pass,true)
  assert.equal(inspectPom('<version>1.0.0-SNAPSHOT</version>').pass,false)
  assert.equal(inspectPom('<project/>').pass,false)
})

test('travel uses its own SQLite products and coupon, not mall defaults',async t=>{
  const pricing={products:[['bag-23kg',16900],['bag-32kg',25900]],coupon:'BAG15',minimumCents:30000,percentOff:15}
  const build='c'.repeat(64),log=[]
  const old=await startStaging({build,cap:2500,pricing,log:e=>log.push(e)})
  const next=await startStaging({build,cap:4000,pricing,log:e=>log.push(e)})
  t.after(async()=>{await old.close();await next.close()})
  const call=async(app,path,body)=>fetch(app.url+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
  for (const [app,expected] of [[old,2500],[next,4000]]){
    const lookup=await call(app,'/api/products/lookup',{sku:'bag-23kg'})
    assert.equal(lookup.status,200)
    const item=await lookup.json()
    assert.equal(item.unitPriceCents,16900)
    assert.equal((await call(app,'/api/products/lookup',{sku:'keyboard'})).status,404)
    const quote=await call(app,'/api/checkout/quote',{sku:item.sku,quantity:2,coupon:'BAG15'})
    assert.equal(quote.status,200)
    assert.deepEqual(await quote.json(),{subtotalCents:33800,discountCents:expected,totalCents:33800-expected})
  }
  assert.equal(log.filter(e=>e.event==='coupons.select').length,2)
  for(const args of [
    {cap:0},{cap:1000001},{cap:2.2},{build:'@'},{log:null},
    {pricing:{...pricing,products:null}},{pricing:{...pricing,products:[]}},{pricing:{...pricing,products:[['bag',1],['bag',2]]}},
    {pricing:{...pricing,products:['bag']}},{pricing:{...pricing,products:[['bag']]}},{pricing:{...pricing,products:[[5,10]]}},
    {pricing:{...pricing,products:[['@',5]]}},{pricing:{...pricing,products:[['bag',1.1]]}},{pricing:{...pricing,products:[['bag',0]]}},
    {pricing:{...pricing,products:[['bag',10000001]]}},{pricing:{...pricing,coupon:undefined}},{pricing:{...pricing,coupon:'bag?'}},
    {pricing:{...pricing,minimumCents:0.1}},{pricing:{...pricing,minimumCents:-1}},{pricing:{...pricing,percentOff:-1}},
    {pricing:{...pricing,percentOff:0.1}},{pricing:{...pricing,percentOff:101}}
  ])await assert.rejects(startStaging({build,cap:2500,log(){},pricing,...args}),/不合法|required/)
})
