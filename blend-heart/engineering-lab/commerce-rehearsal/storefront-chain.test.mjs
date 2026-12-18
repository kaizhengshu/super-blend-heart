import test from 'node:test';
import assert from 'node:assert/strict';
import { startStorefrontChain } from './storefront-chain.mjs';

async function app(t, options) {
  const chain = await startStorefrontChain(options);
  t.after(chain.close);
  return chain;
}
async function request(chain, path, method = 'GET', body, headers = {}) {
  const response = await fetch(chain.url + path, { method, headers: { ...headers,
    ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) });
  return { status: response.status, data: await response.json(), traceId: response.headers.get('x-trace-id') };
}
const order = (chain, idempotencyKey, quantity = 1, sku = 'keyboard') =>
  request(chain, '/api/orders', 'POST', { sku, quantity, idempotencyKey });
const trace = async (chain, id) => (await request(chain, '/api/traces/' + id)).data;
const available = async chain => (await request(chain, '/api/products/keyboard')).data.available;

test('real storefront HTML, product management, pricing snapshot and release traverse one chain', async t => {
  const chain = await app(t);
  const page = await fetch(chain.url);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<h1>商品详情与下单<\/h1>[\s\S]*<form id="checkout">/);
  const product = await request(chain, '/api/products/keyboard');
  assert.equal(product.data.unitPriceCents, 12999);
  assert.equal(product.data.available, 3);
  const detailTrace = await trace(chain, product.traceId);
  assert.deepEqual(detailTrace.events.map(row => row.layer), ['inventory', 'catalog', 'gateway', 'storefront']);
  assert.ok(detailTrace.events.every(row => row.traceId === product.traceId));
  const first = await order(chain, 'price-old-001');
  assert.equal(first.status, 201);
  assert.equal(first.data.order.productRevision, 1);
  assert.equal((await request(chain, '/api/products/keyboard', 'PATCH', { unitPriceCents: 11999, revision: 1 })).status, 403);
  const headers = { Authorization: 'Bearer ' + chain.adminToken };
  const changed = await request(chain, '/api/products/keyboard', 'PATCH', { unitPriceCents: 11999, revision: 1 }, headers);
  assert.equal(changed.data.revision, 2);
  assert.equal((await request(chain, '/api/products/keyboard', 'PATCH', { unitPriceCents: 9999, revision: 1 }, headers)).status, 409);
  assert.equal((await request(chain, '/api/products/keyboard')).data.unitPriceCents, 11999);
  const next = await order(chain, 'price-new-002');
  assert.equal(next.status, 201);
  assert.equal(next.data.order.totalCents, 11999);
  const firstLookup = await request(chain, '/api/orders/' + first.data.order.id);
  assert.equal(firstLookup.data.order.totalCents, 12999);
  assert.equal(await available(chain), 1);
  const cancelled = await request(chain, '/api/orders/' + first.data.order.id, 'DELETE');
  assert.equal(cancelled.data.order.state, 'released');
  assert.equal(await available(chain), 2);
  assert.equal((await request(chain, '/api/orders/' + first.data.order.id, 'DELETE')).data.order.state, 'released');
  assert.equal(await available(chain), 2);
});

test('concurrent duplicate requests create one reservation; reusing key with different quantity fails', async t => {
  const chain = await app(t);
  const [left, right] = await Promise.all([order(chain, 'same-key-001', 2), order(chain, 'same-key-001', 2)]);
  assert.deepEqual([left.status, right.status].sort(), [200, 201]);
  assert.equal(left.data.order.id, right.data.order.id);
  assert.equal([left, right].filter(item => item.data.replayed).length, 1);
  assert.equal((await order(chain, 'same-key-001', 1)).data.code, 'IDEMPOTENCY_CONFLICT');
  assert.equal(await available(chain), 1);
  assert.equal(chain.snapshot().reservations.length, 1);
});

test('separate concurrent orders do not oversell; expiry returns stock without a second cancellation', async t => {
  let now = 1000;
  const chain = await app(t, { reservationMs: 2000, clock: () => now });
  const first = await order(chain, 'initial-001', 1);
  const batch = await Promise.all([order(chain, 'race-aaaa', 2), order(chain, 'race-bbbb', 2)]);
  const accepted = batch.find(item => item.status === 201), denied = batch.find(item => item.status === 409);
  assert.ok(accepted);
  assert.equal(denied.data.code, 'OUT_OF_STOCK');
  assert.equal((await order(chain, 'sold-out-001', 1)).data.code, 'OUT_OF_STOCK');
  assert.equal(await available(chain), 0);
  now = 3000;
  const expired = await request(chain, '/api/orders/' + first.data.order.id);
  assert.equal(expired.data.order.state, 'expired');
  assert.equal(await available(chain), 3);
  assert.equal((await request(chain, '/api/orders/' + first.data.order.id, 'DELETE')).data.order.state, 'expired');
  assert.equal(await available(chain), 3);
});

test('gateway rejects invalid input and fault path never reaches catalog or inventory', async t => {
  const chain = await app(t, { gatewayFault: 'orders-unavailable' });
  const bad = await order(chain, 'bad-key-123', 0);
  assert.equal(bad.status, 422);
  const blocked = await order(chain, 'good-key-123', 1);
  assert.equal(blocked.status, 503);
  for (const { traceId } of [bad, blocked]) {
    const record = await trace(chain, traceId);
    assert.deepEqual(record.events.map(item => item.layer), ['gateway', 'storefront']);
  }
  assert.equal(chain.snapshot().reservations.length, 0);
  assert.equal(await available(chain), 3);
});

test('price changed after browsing: stale revision cannot reserve, explicit current revision can', async t => {
  const chain = await app(t);
  const detail = await request(chain, '/api/products/keyboard');
  const place = (revision, idempotencyKey) => request(chain, '/api/orders', 'POST',
    { sku: 'keyboard', quantity: 1, revision, idempotencyKey });
  const earlier = await place(detail.data.revision, 'before-change-001');
  assert.equal(earlier.status, 201);
  const headers = { Authorization: 'Bearer ' + chain.adminToken };
  await request(chain, '/api/products/keyboard', 'PATCH', { unitPriceCents: 11999, revision: detail.data.revision }, headers);
  const stale = await place(detail.data.revision, 'stale-client-001');
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'PRODUCT_VERSION_CHANGED');
  assert.equal(stale.data.unitPriceCents, 11999);
  assert.deepEqual((await trace(chain, stale.traceId)).events.map(row => row.layer), ['catalog', 'gateway', 'storefront']);
  assert.equal(chain.snapshot().reservations.length, 1);
  assert.equal((await place(detail.data.revision, 'before-change-001')).data.order.id, earlier.data.order.id);
  const refreshed = await place(stale.data.revision, 'explicit-refresh-001');
  assert.equal(refreshed.status, 201);
  assert.equal(refreshed.data.order.unitPriceCents, 11999);
  assert.equal(chain.snapshot().reservations.length, 2);
});

test('cart atomic reserve: no partial hold, aggregate line limits, stable replay, and release both SKUs', async t => {
  const chain=await app(t);
  const palette=async sku=>(await request(chain,'/api/products/'+sku)).data;
  const readStocks=async()=>Promise.all(['keyboard','mug'].map(async sku=>(await palette(sku)).available));
  const [ka,ma]=await Promise.all(['keyboard','mug'].map(palette));
  const line=(product,quantity)=>({sku:product.sku,quantity,revision:product.revision});
  const cart=(id,lines)=>request(chain,'/api/cart-orders','POST',{idempotencyKey:id,lines});
  const before=await readStocks();
  const failed=await cart('cart-empty-001',[line(ka,1),line(ma,ma.available+1)]);
  assert.equal(failed.status,409);
  assert.equal(failed.data.code,'CART_OUT_OF_STOCK');
  assert.deepEqual(await readStocks(),before);
  assert.equal((await cart('cart-limit-001',[line(ka,11),line(ka,10)])).status,422);
  const items=[line(ka,1),line(ma,1),line(ka,1)];
  const [one,two]=await Promise.all([cart('cart-shared-001',items),cart('cart-shared-001',items.slice().reverse())]);
  assert.deepEqual([one.status,two.status].sort(),[200,201]);
  assert.equal(one.data.order.id,two.data.order.id);
  assert.equal(one.data.order.lines.length,2);
  assert.equal(one.data.order.totalCents,2*ka.unitPriceCents+ma.unitPriceCents);
  assert.deepEqual(await readStocks(),[before[0]-2,before[1]-1]);
  assert.equal((await cart('cart-shared-001',[line(ka,1)])).data.code,'IDEMPOTENCY_CONFLICT');
  assert.equal((await request(chain,'/api/cart-orders/'+one.data.order.id,'DELETE')).data.order.state,'released');
  assert.deepEqual(await readStocks(),before);
});

test('cart burst does not oversell, and an old line-price revision does not reserve either line', async t=>{
  const chain=await app(t);
  const first=(await request(chain,'/api/products/keyboard')).data;
  const second=(await request(chain,'/api/products/mug')).data;
  const line=(product)=>({sku:product.sku,quantity:1,revision:product.revision});
  const run=(key,lines)=>request(chain,'/api/cart-orders','POST',{idempotencyKey:key,lines});
  const drift=await request(chain,'/api/products/mug','PATCH',{unitPriceCents:2500,revision:second.revision},{Authorization:'Bearer '+chain.adminToken});
  assert.equal(drift.status,200);
  const stale=await run('cart-stale-001',[line(first),line(second)]);
  assert.equal(stale.data.code,'CART_PRODUCT_VERSION_CHANGED');
  assert.equal((await request(chain,'/api/products/keyboard')).data.available,first.available);
  const lines=[line(first),line(drift.data)];
  const load=await Promise.all(Array.from({length:100},(_,index)=>run('cart-burst-'+String(index).padStart(3,'0'),lines)));
  const accepted=load.filter(x=>x.status===201);
  assert.equal(accepted.length,Math.min(first.available,second.available));
  assert.ok(load.filter(x=>x.status!==201).every(x=>x.status===409&&x.data.code==='CART_OUT_OF_STOCK'));
  assert.equal((await request(chain,'/api/products/keyboard')).data.available,first.available-accepted.length);
  assert.equal((await request(chain,'/api/products/mug')).data.available,second.available-accepted.length);
});

test('cart read-after-unknown adopts the committed internal reservation without a second inventory POST',async t=>{
  const chain=await app(t);
  const original=globalThis.fetch;
  let commits=0;
  globalThis.fetch=async(url,options)=>{
    const response=await original(url,options);
    if(String(url).endsWith('/cart-reservations')&&options?.method==='POST'&&response.status===201){
      commits++;
      if(commits===1){
        await response.arrayBuffer();
        throw Error('simulated lost inventory response, after actual committed HTTP 201');
      }
    }
    return response;
  };
  t.after(()=>{globalThis.fetch=original;});
  const requested={idempotencyKey:'cart-internal-response-loss-01',lines:[
    {sku:'keyboard',quantity:1,revision:1},{sku:'mug',quantity:1,revision:1}]};
  const lost=await request(chain,'/api/cart-orders','POST',requested);
  assert.equal(lost.status,502);
  assert.equal(lost.data.code,'CART_RESULT_UNKNOWN');
  assert.equal(chain.snapshot().reservations.length,2);
  const found=await request(chain,'/api/cart-orders','POST',requested);
  assert.equal(found.status,200);
  assert.equal(found.data.replayed,true);
  assert.equal(found.data.order.lines.length,2);
  const same=await request(chain,'/api/cart-orders','POST',requested);
  assert.equal(same.data.order.id,found.data.order.id);
  assert.equal(commits,1);
  assert.equal((await request(chain,'/api/cart-orders/'+found.data.order.id,'DELETE')).data.order.state,'released');
});
