import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { startStorefrontChain } from './storefront-chain.mjs';

const source = new URL('./storefront-chain.mjs', import.meta.url);
const lines = [{ sku: 'keyboard', quantity: 1, revision: 1 }, { sku: 'mug', quantity: 1, revision: 1 }];
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'bh-p03-restart-'));
  const stateFile = join(dir, 'commerce.sqlite');
  const children = [];
  t.after(async () => {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await child.exited;
    }
    await rm(dir, { recursive: true, force: true });
  });
  return {
    stateFile,
    async launch(fault = 'none') {
      const child = spawn(process.execPath, ['--input-type=module', '-e', `
        import {startStorefrontChain} from ${JSON.stringify(source.href)};
        const [stateFile,fault] = process.argv.slice(1);
        const base = globalThis.fetch;
        globalThis.fetch = async (input,init) => {
          const affected = new URL(input).pathname === '/cart-reservations' && init?.method === 'POST';
          if (affected && fault === 'before-inventory') process.exit(82);
          const response = await base(input,init);
          if (affected && fault === 'after-inventory') {
            if (response.status!==201) process.exit(99);
            await response.arrayBuffer();
            process.exit(81);
          }
          return response;
        };
        const app = await startStorefrontChain({stateFile, reservationMs: 180000});
        console.log(JSON.stringify({url:app.url, adminToken:app.adminToken}));
        await onceSignal();
        await app.close();
        function onceSignal(){return new Promise(resolve=>process.once('SIGTERM',resolve));}
      `, stateFile, fault], { stdio: ['ignore', 'pipe', 'pipe'] });
      const frontend = createInterface({ input: child.stdout });
      let error = '';
      child.stderr.on('data', chunk => { error += chunk; });
      const exited = once(child, 'exit');
      children.push({ get exitCode(){return child.exitCode;},get signalCode(){return child.signalCode;},
        kill:()=>child.kill('SIGKILL'),exited });
      const ready = await Promise.race([
        once(frontend, 'line').then(([line]) => JSON.parse(line)),
        exited.then(([code]) => { throw new Error('Child stopped at startup ' + code + ' ' + error); }),
      ]);
      return { ...ready, exited, stop: () => child.kill('SIGTERM'), kill: () => child.kill('SIGKILL') };
    },
  };
}
async function api({ url }, path, method = 'GET', body, headers) {
  const response = await fetch(url + path, { method, ...(body && { body: JSON.stringify(body) }),
    headers: { ...(body && { 'content-type': 'application/json' }), ...headers }, signal: AbortSignal.timeout(5000) });
  return { status: response.status, data: await response.json(), traceId: response.headers.get('x-trace-id') };
}
const cart = (app, id, payload = lines) => api(app, '/api/cart-orders', 'POST', { idempotencyKey: id, lines: payload });
const item = (app, id, quantity = 1) => api(app, '/api/orders', 'POST', { sku: 'mug', quantity, idempotencyKey: id, revision: 1 });
const stock = async app => Promise.all(['keyboard','mug'].map(async sku => (await api(app, '/api/products/' + sku)).data.available));

test('real process restarts recover original prices, stock, conflict, release and single/cart keys', async t => {
  const { launch } = await fixture(t);
  const first = await launch();
  assert.deepEqual(await stock(first), [3,4]);
  const cartOrder = await cart(first, 'restart-cart-001');
  const smallOrder = await item(first, 'restart-item-001');
  assert.equal(cartOrder.status, 201);
  assert.equal(smallOrder.status, 201);
  assert.deepEqual(await stock(first), [2,2]);
  const update = await api(first, '/api/products/keyboard', 'PATCH', { unitPriceCents: 9999, revision: 1 },
    { authorization: 'Bearer ' + first.adminToken });
  assert.equal(update.status, 200);
  first.kill();
  assert.equal((await first.exited)[1], 'SIGKILL');

  const reopened = await launch();
  assert.equal((await api(reopened, '/api/products/keyboard')).data.unitPriceCents, 9999);
  const replay = await cart(reopened,'restart-cart-001', [...lines].reverse());
  assert.equal(replay.status, 200);
  assert.equal(replay.data.replayed, true);
  assert.deepEqual(replay.data.order, cartOrder.data.order);
  assert.equal(replay.data.order.totalCents, 15598);
  assert.deepEqual((await item(reopened,'restart-item-001')).data.order, smallOrder.data.order);
  assert.equal((await cart(reopened,'restart-cart-001',[{...lines[0],quantity:2},lines[1]])).data.code, 'IDEMPOTENCY_CONFLICT');
  assert.deepEqual(await stock(reopened), [2,2]);

  const cancelled = await api(reopened, '/api/cart-orders/' + replay.data.order.id, 'DELETE');
  assert.equal(cancelled.data.order.state, 'released');
  assert.deepEqual(await stock(reopened), [3,3]);
  reopened.stop();
  assert.equal((await reopened.exited)[0], 0);

  const final = await launch();
  const old = await cart(final, 'restart-cart-001');
  assert.equal(old.data.order.id, replay.data.order.id);
  assert.equal(old.data.order.state, 'released');
  assert.deepEqual(await stock(final), [3,3]);
  assert.equal((await api(final, '/api/orders/' + smallOrder.data.order.id, 'DELETE')).data.order.state, 'released');
  assert.deepEqual(await stock(final), [3,4]);
});

test('process exits after inventory commits but before order receipt: read the original reservation, never re-reserve', async t => {
  const { launch } = await fixture(t);
  const broken = await launch('after-inventory');
  await assert.rejects(cart(broken, 'crash-after-hold'));
  assert.equal((await broken.exited)[0],81);
  const reopened = await launch();
  assert.deepEqual(await stock(reopened), [2,3]);
  await api(reopened, '/api/products/keyboard', 'PATCH', { unitPriceCents: 8899, revision: 1 },
    { authorization: 'Bearer ' + reopened.adminToken });
  const actual = await cart(reopened, 'crash-after-hold');
  assert.equal(actual.status, 200);
  assert.equal(actual.data.replayed, true);
  assert.equal(actual.data.order.totalCents, 15598);
  assert.equal(actual.data.order.state, 'reserved');
  const actualTrace = await api(reopened,'/api/traces/'+actual.traceId);
  assert.deepEqual(actualTrace.data.events.filter(event => event.layer === 'inventory').map(event => event.method), ['GET']);
  assert.deepEqual(await stock(reopened), [2,3]);
  assert.equal((await api(reopened, '/api/cart-orders/' + actual.data.order.id, 'DELETE')).data.order.state, 'released');
  assert.deepEqual(await stock(reopened), [3,4]);
});

test('process exits after intent but before reservation: unknown receipt is not dispatched or overwritten', async t => {
  const { launch } = await fixture(t);
  const broken = await launch('before-inventory');
  await assert.rejects(cart(broken, 'crash-before-hold'));
  assert.equal((await broken.exited)[0], 82);
  const reopened = await launch();
  assert.deepEqual(await stock(reopened), [3,4]);
  const unknown = await cart(reopened,'crash-before-hold');
  assert.equal(unknown.status, 502);
  assert.equal(unknown.data.code,'CART_RESULT_UNKNOWN');
  const record = await api(reopened,'/api/traces/'+unknown.traceId);
  assert.deepEqual(record.data.events.filter(event => event.layer === 'inventory').map(event => [event.method,event.status]),
    [['GET',404]]);
  assert.equal((await cart(reopened,'crash-before-hold',[lines[0]])).data.code,'IDEMPOTENCY_CONFLICT');
  assert.deepEqual(await stock(reopened), [3,4]);
});

test('a single local owner prevents independent snapshots; extension JSON and expiry survive reopen', async t => {
  const { stateFile } = await fixture(t);
  let now = 30_000;
  const existing = await startStorefrontChain({ stateFile, reservationMs: 3000, clock: () => now });
  try {
    await assert.rejects(startStorefrontChain({ stateFile }), /already open/);
    existing.writeExtension('p04.synthetic', { sku: 'mug', flags: [true] });
    const clone = existing.readExtension('p04.synthetic');
    clone.flags[0] = false;
    assert.deepEqual(existing.readExtension('p04.synthetic').flags, [true]);
    const c = await cart(existing, 'expire-on-reopen');
    assert.equal(c.status,201);
  } finally { await existing.close(); }
  now += 5000;
  const restored = await startStorefrontChain({ stateFile, reservationMs: 3000, clock: () => now });
  try {
    assert.deepEqual(restored.readExtension('p04.synthetic'), { sku: 'mug', flags: [true] });
    assert.deepEqual(await stock(restored), [3,4]);
    const c = await cart(restored, 'expire-on-reopen');
    assert.equal(c.data.order.state, 'expired');
    assert.deepEqual(await stock(restored), [3,4]);
  } finally { await restored.close(); }
});
