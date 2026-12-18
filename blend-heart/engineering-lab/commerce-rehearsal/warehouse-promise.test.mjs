import test from 'node:test'
import assert from 'node:assert/strict'
import {createWarehousePromise,regionalSkus} from './warehouse-promise.mjs'

const {keyboard,mug}=regionalSkus
const line=(sku,quantity=1)=>({sku,quantity})
const mixed=[line(keyboard),line(mug)]
const request=(city,items=mixed,allowSplit=false)=>({city,items,allowSplit})
const roundtrip=value=>JSON.parse(JSON.stringify(value))

test('unknown or uncovered cities, regional stock shortage and split policy are distinct',()=>{
  const warehouse=createWarehousePromise()
  for(const city of ['remote-city','unknown-city']){
    assert.equal(warehouse.quote(request(city)).code,'REGION_UNCOVERED')
  }
  assert.equal(warehouse.quote(request('south-city')).code,'REGION_OUT_OF_STOCK')
  assert.equal(warehouse.quote(request('split-city')).code,'WAREHOUSE_SPLIT_REQUIRED')
  assert.equal(warehouse.quote(request('split-city',[line('keyboard')],true)).code,'INVALID_WAREHOUSE_REQUEST')
  assert.equal(warehouse.quote(request('north-city',[line(keyboard,2),line(keyboard,19)],true)).code,'INVALID_WAREHOUSE_REQUEST')
})

test('one warehouse takes precedence; split uses two reachable warehouses and the slower ETA',()=>{
  const warehouse=createWarehousePromise()
  const one=warehouse.quote(request('north-city',mixed,true)).plan
  assert.equal(one.packages.length,1)
  assert.equal(one.packages[0].warehouseId,'central')
  assert.equal(one.etaDays,2)
  const split=warehouse.quote(request('split-city',mixed,true)).plan
  assert.deepEqual(split.packages,[
    {warehouseId:'north',etaDays:1,items:[line(keyboard)]},
    {warehouseId:'south',etaDays:3,items:[line(mug)]},
  ])
  assert.equal(split.etaDays,3)
  assert.equal(warehouse.quote(request('split-city',[...mixed].reverse(),true)).plan.label,split.label)
  assert.equal(warehouse.quote(request('split-city',[line(keyboard,3)],true)).code,'REGION_OUT_OF_STOCK')
})

test('a stale label never silently reroutes or partially debits across warehouses',()=>{
  const warehouse=createWarehousePromise()
  const a=warehouse.quote(request('north-city',mixed,true)).plan
  const first=warehouse.reserve(a,{id:'first'})
  assert.equal(first.ok,true)
  const stock=warehouse.stock()
  const stale=warehouse.reserve(a,{id:'new'})
  assert.equal(stale.code,'WAREHOUSE_PLAN_CHANGED')
  assert.deepEqual(stale.quote.plan.packages.map(p=>p.warehouseId),['north','central'])
  assert.notEqual(stale.quote.plan.label,a.label)
  assert.deepEqual(warehouse.stock(),stock)
  assert.equal(warehouse.reservation('new'),null)
  const forged=roundtrip(stale.quote.plan)
  forged.packages[1].etaDays=1
  assert.equal(warehouse.reserve(forged,{id:'bad'}).code,'WAREHOUSE_PLAN_CHANGED')
  assert.deepEqual(warehouse.stock(),stock)
  assert.equal(warehouse.reserve(stale.quote.plan,{id:'new'}).ok,true)
  assert.equal(warehouse.stock().north[keyboard],1)
  assert.equal(warehouse.stock().central[mug],0)
  assert.equal(warehouse.stock().south[mug],2)
})

test('unrelated stock changes do not invalidate an unchanged promise label',()=>{
  const warehouse=createWarehousePromise()
  const original=warehouse.quote(request('split-city',mixed,true)).plan
  const southCup=warehouse.quote(request('south-city',[line(mug)],true)).plan
  assert.equal(warehouse.reserve(southCup,{id:'cup'}).ok,true)
  assert.equal(warehouse.quote(request('split-city',mixed,true)).plan.label,original.label)
  assert.equal(warehouse.reserve(original,{id:'mixed'}).ok,true)
})

test('cancelling after restart releases ONLY the original packages once; replay returns original evidence',()=>{
  const initial=createWarehousePromise()
  const before=initial.stock()
  const plan=initial.quote(request('split-city',mixed,true)).plan
  const order=initial.reserve(plan,{id:'order-a'})
  assert.ok(order.ok)
  assert.deepEqual(initial.reserve(plan,{id:'order-a'}),{...order,replayed:true})
  const alternate=initial.quote(request('north-city',mixed,true)).plan
  assert.equal(initial.reserve(alternate,{id:'order-a'}).code,'WAREHOUSE_RESERVATION_CONFLICT')
  const restarted=createWarehousePromise({snapshot:roundtrip(initial.snapshot())})
  assert.deepEqual(restarted.reservation('order-a'),order.reservation)
  assert.deepEqual(restarted.stock(),initial.stock())
  const result=restarted.release({id:'order-a',plan:alternate})
  assert.equal(result.reservation.state,'released')
  assert.deepEqual(result.reservation.plan,plan)
  assert.deepEqual(restarted.stock(),before)
  assert.equal(restarted.release('order-a').replayed,true)
  assert.equal(restarted.reserve(plan,{id:'order-a'}).reservation.state,'released')
  assert.deepEqual(restarted.stock(),before)
  assert.deepEqual(createWarehousePromise({snapshot:roundtrip(restarted.snapshot())}).stock(),before)
})

test('rerun from trusted snapshot requires identical configured topology and no leaked mutable references',()=>{
 const warehouse=createWarehousePromise()
 const original=warehouse.quote(request('split-city',mixed,true)).plan
 const response=warehouse.reserve(original)
 response.reservation.plan.packages[0].items[0].quantity=100
 const stock=warehouse.stock()
 stock.north[keyboard]=100
 const snapshot=warehouse.snapshot()
 assert.deepEqual(warehouse.reservation(response.reservation.id).plan,original)
 assert.ok(warehouse.stock().north[keyboard]<100)
 assert.throws(()=>createWarehousePromise({snapshot,cities:{alternate:{north:1}}}),/快照与仓库配置不匹配/)
 const a=createWarehousePromise({snapshot})
 const next=a.reserve(a.quote(request('north-city',[line(mug)])).plan)
 assert.notEqual(next.reservation.id,response.reservation.id)
})
