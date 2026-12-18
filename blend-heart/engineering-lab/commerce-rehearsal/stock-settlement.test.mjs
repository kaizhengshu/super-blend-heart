import test from 'node:test';
import assert from 'node:assert/strict';
import {createStockSettlement} from './stock-settlement.mjs';

const sku='lifecycle-keyboard';
const reserve={version:'reserve-v1',mode:'reserve-on-order',ttlMs:100};
const deduct={version:'deduct-v2',mode:'deduct-on-payment',ttlMs:200};
const system=(rule=reserve,quantity=3)=>createStockSettlement({products:{[sku]:quantity},rule});
const e=(id,type,at,details)=>({id,type,at,...details});
const place=(id,orderId,at,quantity)=>e(id,'place',at,{orderId,quantity,sku});
const pay=(id,orderId,at,paymentId)=>e(id,'payment',at,{orderId,paymentId});
const state=(d,onHand,reserved)=>assert.deepEqual(d.stock(sku),{sku,onHand,reserved,available:onHand-reserved});
const restore=d=>createStockSettlement({snapshot:JSON.parse(JSON.stringify(d.snapshot()))});

test('拍下预占不立即扣总库存；支付转扣，同请求重试不重复处理',()=>{
  const d=system();
  const request=place('place-once','o1',10,2);
  const first=d.apply(request);
  assert.equal(first.code,'ORDER_PLACED');
  assert.equal(first.order.status,'awaiting-payment');
  assert.equal(first.order.rule.version,'reserve-v1');
  state(d,3,2);
  assert.deepEqual(d.apply({...request,at:11}),{...first,idempotent:true});
  assert.equal(d.apply({...request,quantity:1,at:12}).code,'EVENT_ID_CONFLICT');
  assert.equal(d.apply(place('place-new','o2',12,2)).code,'STOCK_INSUFFICIENT');
  state(d,3,2);
  const payment=pay('pay-once','o1',13,'fake-p1');
  const settled=d.apply(payment);
  assert.equal(settled.code,'PAYMENT_SETTLED');
  assert.equal(settled.order.status,'paid');
  state(d,1,0);
  assert.deepEqual(d.apply({...payment,at:999}),{...settled,idempotent:true});
  assert.deepEqual(d.apply(pay('new-envelope','o1',14,'fake-p1')),{...settled,idempotent:true});
  state(d,1,0);
});

test('付款才扣允许超额待付，支付竞争胜者扣库存，缺货只生成一份待补偿',()=>{
  const d=system(deduct,2);
  assert.equal(d.apply(place('a','o1',10,2)).order.reserved,false);
  assert.equal(d.apply(place('b','o2',11,2)).order.reserved,false);
  state(d,2,0);
  assert.equal(d.apply(pay('p1','o1',12,'synthetic-1')).code,'PAYMENT_SETTLED');
  const pending=d.apply(pay('p2','o2',12,'synthetic-2'));
  assert.equal(pending.code,'PAYMENT_COMPENSATION_PENDING');
  assert.equal(pending.order.status,'compensation-pending');
  assert.equal(pending.compensation.reason,'PAID_WITHOUT_AVAILABLE_STOCK');
  assert.equal(pending.compensation.simulation,true);
  assert.equal(d.apply(pay('p3','o2',13,'synthetic-2')).idempotent,true);
  assert.equal(d.apply(pay('p4','o1',14,'synthetic-2')).code,'PAYMENT_ID_CONFLICT');
  state(d,0,0);
  assert.deepEqual(d.compensations(),[pending.compensation]);
});

test('按托管时间处理取消、到期与付款竞争，释放只执行一次',()=>{
  for(const first of ['cancel','expire','payment']){
    const d=system();
    d.apply(place('a','o',10,2));
    const input=first==='payment'?pay('x','o',110,'synthetic'):e('x',first,110,{orderId:'o'});
    const result=d.apply(input);
    state(d,3,0);
    if(first==='payment')assert.equal(result.compensation.reason,'PAYMENT_AFTER_EXPIRED');
    else assert.equal(result.code,'ORDER_EXPIRED');
    assert.equal(d.apply(e('y','cancel',110,{orderId:'o'})).ok,false);
    assert.equal(d.order('o').closedAt,110);
    state(d,3,0);
  }
  for(const first of ['cancel','payment']){
    const d=system();
    d.apply(place('a','o',10,2));
    const cancellation=e('c','cancel',15,{orderId:'o'}), payment=pay('p','o',15,'synthetic');
    if(first==='cancel'){
      assert.equal(d.apply(cancellation).code,'ORDER_CANCELLED');
      assert.equal(d.apply(payment).compensation.reason,'PAYMENT_AFTER_CANCELLED');
      state(d,3,0);
    }else{
      assert.equal(d.apply(payment).code,'PAYMENT_SETTLED');
      assert.equal(d.apply(cancellation).code,'ORDER_ALREADY_CLOSED');
      state(d,1,0);
    }
  }
});

test('新规则仅影响新订单，旧预占受保护；到期扫尾后可为新单结算',()=>{
  const d=system();
  d.apply(place('old','old-order',10,2));
  const changed=d.apply(e('new-rule','rule',11,{rule:deduct}));
  assert.equal(changed.code,'RULE_CHANGED');
  assert.equal(d.apply(e('old-version','rule',12,{rule:{...reserve,ttlMs:1}})).code,'RULE_VERSION_EXISTS');
  assert.equal(d.apply(place('new','new-order',13,2)).order.rule.version,'deduct-v2');
  assert.equal(d.order('old-order').rule.version,'reserve-v1');
  assert.equal(d.order('old-order').expiresAt,110);
  assert.equal(d.apply(pay('early-pay','new-order',14,'new-payment')).compensation.reason,'PAID_WITHOUT_AVAILABLE_STOCK');
  state(d,3,2);
  assert.equal(d.apply(place('later','later-order',109,3)).ok,true);
  assert.equal(d.apply(pay('later-pay','later-order',110,'later-payment')).code,'PAYMENT_SETTLED');
  assert.equal(d.order('old-order').status,'expired');
  state(d,0,0);
});

test('JSON 保存与重放恢复订单、付款幂等性、补偿和规则，不暴露可改动状态',()=>{
  const a=system(deduct);
  a.apply(place('place-a','a',10,3));
  a.apply(place('place-b','b',11,2));
  const paid=a.apply(pay('pay-a','a',12,'payment-a'));
  const compensation=a.apply(pay('pay-b','b',13,'payment-b'));
  const b=restore(a);
  assert.deepEqual(b.snapshot(),a.snapshot());
  assert.deepEqual(b.order('a'),paid.order);
  assert.deepEqual(b.compensations(),[compensation.compensation]);
  assert.deepEqual(b.apply(pay('pay-b','b',500,'payment-b')),{...compensation,idempotent:true});
  assert.equal(b.apply(pay('new-payload','b',14,'payment-b')).idempotent,true);
  assert.equal(b.apply(e('time-out-of-order','expire',1,{orderId:'b'})).code,'EVENT_TIME_BACKWARDS');
  const altered=b.snapshot();altered.events[0].quantity=1;b.order('a').rule.mode='changed';
  assert.equal(b.order('a').quantity,3);
  const duplicate=a.snapshot();duplicate.events.push(duplicate.events.at(-1));
  assert.throws(()=>createStockSettlement({snapshot:duplicate}),/INVALID_STOCK_SETTLEMENT_JOURNAL/);
  assert.deepEqual(restore(b).snapshot(),b.snapshot());
});

test('额外付款只待补偿，保留原已支付状态与库存；伪事件不会改变状态',()=>{
  const d=system();
  d.apply(place('a','o',10,1));
  d.apply(pay('paid','o',11,'original'));
  const duplicate=d.apply(pay('double','o',12,'extra'));
  assert.equal(duplicate.compensation.reason,'DUPLICATE_PAYMENT');
  assert.equal(d.order('o').status,'paid');
  assert.equal(d.order('o').paymentId,'original');
  const before=d.snapshot();
  assert.equal(d.apply({...pay('fake','o',13,'fake'),amount:1}).code,'INVALID_EVENT');
  assert.deepEqual(d.snapshot(),before);
  state(d,2,0);
});
