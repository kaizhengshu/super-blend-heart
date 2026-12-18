const schema = 1;
const modes = ['reserve-on-order', 'deduct-on-payment'];
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,95}$/.test(value);
const number = value => Number.isSafeInteger(value) && value >= 0;
const count = value => number(value) && value <= 1000000000;
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) &&
  [Object.prototype, null].includes(Object.getPrototypeOf(value));
const keys = (value, allowed) => plain(value) && Object.keys(value).length === allowed.length &&
  allowed.every(key => Object.hasOwn(value, key));
const copy = value => structuredClone(value);
const fail = (code, details) => ({ok:false,code,...details});
const good = (code, details) => ({ok:true,code,...details});

function normalRule(rule) {
  if (!keys(rule, ['version','mode','ttlMs']) || !id(rule.version) || !modes.includes(rule.mode) ||
      !number(rule.ttlMs) || rule.ttlMs < 1 || rule.ttlMs > 86400000) return null;
  return {version:rule.version,mode:rule.mode,ttlMs:rule.ttlMs};
}
function normalProducts(products) {
  if (!plain(products) || !Object.keys(products).length || Object.keys(products).length > 100 ||
      Object.entries(products).some(([key,value]) => !id(key) || !count(value))) return null;
  return Object.fromEntries(Object.entries(products));
}
function normalEvent(value) {
  if (!plain(value) || !id(value.id) || !number(value.at)) return null;
  const base = {id:value.id,type:value.type,at:value.at};
  const match = (...extras) => keys(value,['id','type','at',...extras]);
  if (value.type === 'rule') {
    const rule=match('rule')&&normalRule(value.rule);
    return rule?{...base,rule}:null;
  }
  if (!id(value.orderId)) return null;
  const order = {...base,orderId:value.orderId};
  if (value.type === 'place') return match('orderId','sku','quantity')&&id(value.sku)&&count(value.quantity)&&
    value.quantity>0?{...order,sku:value.sku,quantity:value.quantity}:null;
  if (value.type === 'payment') return match('orderId','paymentId')&&id(value.paymentId)?{...order,paymentId:value.paymentId}:null;
  return ['cancel','expire'].includes(value.type)&&match('orderId')?order:null;
}

/**
 * Deterministic simulation only. Never calls a payment, refund or stock system.
 * Apply synchronously under a single writer and persist snapshot atomically before
 * acknowledging if an adapter needs process-level durability. "at" is the
 * adapter's observed timestamp, never an instruction from an event producer.
 */
export function createStockSettlement(options={}) {
  const restore=Object.hasOwn(options,'snapshot');
  const previous=restore?options.snapshot:null;
  if (restore && (!keys(previous,['version','products','initialRule','events']) || previous.version!==schema ||
      !Array.isArray(previous.events))) throw new TypeError('INVALID_STOCK_SETTLEMENT_SNAPSHOT');
  const products=normalProducts(restore?previous.products:options.products);
  const initialRule=normalRule(restore?previous.initialRule:options.rule);
  if (!products || !initialRule) throw new TypeError('INVALID_STOCK_SETTLEMENT_SEED');

  const ledger=new Map(Object.entries(products).map(([sku,onHand])=>[sku,{sku,onHand,reserved:0}]));
  const orders=new Map(), receipts=new Map(), payments=new Map(), todos=new Map(), versions=new Set([initialRule.version]);
  const journal=[];
  let activeRule=initialRule, clock=0;

  function stock(sku) {
    const row=ledger.get(sku);
    return row?{...row,available:row.onHand-row.reserved}:undefined;
  }
  const order=id=>orders.has(id)?copy(orders.get(id)):undefined;
  const detail=row=>({order:copy(row),stock:stock(row.sku)});
  const tasks=()=>Array.from(todos.values(),copy);
  function release(row) {
    if (!row.reserved) return;
    ledger.get(row.sku).reserved-=row.quantity;
    row.reserved=false;
  }
  function sweep(at) {
    for (const row of orders.values())if(row.status==='awaiting-payment'&&at>=row.expiresAt) {
      release(row);
      row.status='expired';
      row.closedAt=row.expiresAt;
    }
  }
  function compensate(row,event,reason,terminal=true) {
    const todo={id:'COMP-'+event.paymentId,orderId:row.id,paymentId:event.paymentId,reason,
      state:'pending',createdAt:event.at,simulation:true};
    if (terminal) {
      row.priorStatus=row.status;
      row.status='compensation-pending';
      row.closedAt??=event.at;
    }
    todos.set(todo.id,todo);
    return good('PAYMENT_COMPENSATION_PENDING',{...detail(row),compensation:copy(todo)});
  }
  function decide(event) {
    const {type,orderId,at}=event;
    if (type==='rule') {
      if (versions.has(event.rule.version)) return fail('RULE_VERSION_EXISTS');
      activeRule=event.rule;
      versions.add(activeRule.version);
      return good('RULE_CHANGED',{rule:copy(activeRule)});
    }
    const row=orders.get(orderId);
    if (type==='place') {
      if (row) return fail('ORDER_ALREADY_EXISTS',detail(row));
      const {sku,quantity}=event, record=ledger.get(sku);
      if (!record) return fail('SKU_NOT_FOUND');
      const reserve=activeRule.mode==='reserve-on-order';
      if (reserve&&record.onHand-record.reserved<quantity) return fail('STOCK_INSUFFICIENT',{stock:stock(sku)});
      if (!number(at+activeRule.ttlMs)) return fail('INVALID_DEADLINE');
      if (reserve) record.reserved+=quantity;
      const next={id:orderId,sku,quantity,status:'awaiting-payment',reserved:reserve,
        rule:copy(activeRule),createdAt:at,expiresAt:at+activeRule.ttlMs};
      orders.set(orderId,next);
      return good('ORDER_PLACED',detail(next));
    }
    if (!row) return fail('ORDER_NOT_FOUND');

    if (type==='expire') {
      if (row.status==='expired') return good('ORDER_EXPIRED',detail(row));
      if (row.status==='awaiting-payment') return fail('ORDER_NOT_DUE',detail(row));
      return fail('ORDER_ALREADY_CLOSED',detail(row));
    }
    if (type==='cancel') {
      if (row.status==='cancelled') return good('ORDER_CANCELLED',detail(row));
      if (row.status!=='awaiting-payment') return fail(row.status==='expired'?'ORDER_EXPIRED':'ORDER_ALREADY_CLOSED',detail(row));
      release(row);
      row.status='cancelled';
      row.closedAt=at;
      return good('ORDER_CANCELLED',detail(row));
    }
    const prior=payments.get(event.paymentId);
    if (prior) return prior.orderId===orderId?{...copy(prior.result),idempotent:true}:fail('PAYMENT_ID_CONFLICT');
    let result;
    if (row.status==='paid') result=compensate(row,event,'DUPLICATE_PAYMENT',false);
    else if (row.status!=='awaiting-payment')
      result=compensate(row,event,row.status==='compensation-pending'?'ORDER_ALREADY_IN_COMPENSATION':'PAYMENT_AFTER_'+row.status.toUpperCase(),
        row.status!=='compensation-pending');
    else {
      const inventory=ledger.get(row.sku);
      if (!row.reserved && inventory.onHand-inventory.reserved<row.quantity) {
        result=compensate(row,event,'PAID_WITHOUT_AVAILABLE_STOCK');
      } else {
        // Check free stock in pay-to-deduct mode; reservations on other orders
        // stay protected even when they were opened under an older rule.
        release(row);
        inventory.onHand-=row.quantity;
        row.status='paid';
        row.paymentId=event.paymentId;
        row.closedAt=at;
        result=good('PAYMENT_SETTLED',detail(row));
      }
    }
    payments.set(event.paymentId,{orderId,result:copy(result)});
    return result;
  }
  function apply(raw) {
    const event=normalEvent(raw);
    if (!event) return fail('INVALID_EVENT');
    const {at:_observedAt,...request}=event;
    const fingerprint=JSON.stringify(request), prior=receipts.get(event.id);
    if (prior) return prior.fingerprint===fingerprint?{...copy(prior.result),idempotent:true}:fail('EVENT_ID_CONFLICT');
    let result;
    if (event.at<clock) result=fail('EVENT_TIME_BACKWARDS');
    else {
      clock=event.at;
      sweep(clock);
      result=decide(event);
    }
    journal.push(event);
    receipts.set(event.id,{fingerprint,result:copy(result)});
    return result;
  }
  if (restore) for (const event of previous.events) {
    const before=journal.length, outcome=apply(event);
    if (['INVALID_EVENT','EVENT_ID_CONFLICT'].includes(outcome.code)||journal.length!==before+1)
      throw new TypeError('INVALID_STOCK_SETTLEMENT_JOURNAL');
  }
  return {apply,snapshot:()=>copy({version:schema,products,initialRule,events:journal}),stock,order,compensations:tasks};
}
