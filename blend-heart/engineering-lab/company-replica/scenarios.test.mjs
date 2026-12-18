import {test} from 'node:test'
import assert from 'node:assert/strict'
import {getScenario,scenarioIds} from './scenarios.mjs'
import {computeQuote} from './staging-app.mjs'

function quote(s,cap){
  const price=new Map(s.products).get(s.case.sku)
  return computeQuote(price*s.case.quantity,{minimumCents:s.minimumCents,percentOff:s.percentOff,capCents:cap})
}

test('默认商城数据和原有复测锚点逐项兼容',()=>{
  const s=getScenario()
  assert.equal(s,getScenario('mall'))
  assert.equal(s.systemId,'mall')
  assert.equal(s.coupon,'SAVE10')
  assert.deepEqual(s.products,[['keyboard',12999],['mug',2599]])
  assert.deepEqual(s.case,{id:'MALL-CAP-15',sku:'keyboard',quantity:2,expectedDiscountCents:1500})
  assert.deepEqual(quote(s,s.baselineCap),{subtotalCents:25998,discountCents:1000,totalCents:24998})
  assert.deepEqual(quote(s,s.candidateCap),{subtotalCents:25998,discountCents:1500,totalCents:24498})
})

test('合成航旅使用独立业务目录、门槛、折扣、用例与差异制品预期',()=>{
  const s=getScenario('travel'),mall=getScenario('mall')
  assert.equal(s.systemId,'travel')
  for(const k of ['coupon','minimumCents','percentOff','baselineCap','candidateCap','requirement','spec'])assert.notEqual(s[k],mall[k],k)
  assert.deepEqual(s.case,{id:'TRAVEL-BAG-CAP-40',sku:'bag-23kg',quantity:2,expectedDiscountCents:4000})
  assert.equal(new Map(mall.products).has(s.case.sku),false)
  assert.deepEqual(quote(s,s.baselineCap),{subtotalCents:33800,discountCents:2500,totalCents:31300})
  assert.deepEqual(quote(s,s.candidateCap),{subtotalCents:33800,discountCents:4000,totalCents:29800})
  assert.notEqual(quote(s,s.baselineCap).discountCents,s.case.expectedDiscountCents)
  assert.equal(quote(s,s.candidateCap).discountCents,s.case.expectedDiscountCents)
  assert.deepEqual(computeQuote(29999,{minimumCents:s.minimumCents,percentOff:s.percentOff,capCents:s.candidateCap}),{minimumCents:30000})
  assert.equal(computeQuote(30000,{minimumCents:s.minimumCents,percentOff:s.percentOff,capCents:s.candidateCap}).discountCents,4000)
})

test('只接受固定场景；目录及用例不可改动；数据适合 JSON 制品',()=>{
  assert.deepEqual(scenarioIds,['mall','travel'])
  for(const input of [null,{},'MALL','../travel','constructor','__proto__','travel '])
    assert.throws(()=>getScenario(input),/仅支持 mall 或 travel/)
  const s=getScenario('travel')
  for(const value of [s,s.case,s.products,s.products[0],scenarioIds])assert.ok(Object.isFrozen(value))
  assert.throws(()=>{s.case.expectedDiscountCents=2500},TypeError)
  assert.throws(()=>{s.products[0][1]=999},TypeError)
  assert.deepEqual(JSON.parse(JSON.stringify(s)),structuredClone(s))
})
