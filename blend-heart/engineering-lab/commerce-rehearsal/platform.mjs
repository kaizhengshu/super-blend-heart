import { createServer } from 'node:http';
import { once } from 'node:events';
import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { quote } from '../projects/mall/domain.mjs';
import { availability } from '../projects/inventory/domain.mjs';
import { rate } from '../projects/fulfillment/domain.mjs';
import { scenarios, scenarioInfo, seedVersion } from './seeds.mjs';

const sha = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail = (status, code) => ({ status, body: { code } });
const ok = body => ({ status: 200, body });
const normalize = ({ status, ...body }) => ({ status, body });
const fixedTime = Date.parse('2026-12-18T00:00:00Z');
const safeCount = n => Number.isSafeInteger(n) && n > 0 && n <= 20;

function authorised(request, token) {
  const given = Buffer.from(String(request.headers.authorization ?? ''));
  const expected = Buffer.from('Bearer ' + token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
function json(response, status, body, traceId) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
    ...(traceId && { 'x-trace-id': traceId }) });
  response.end(JSON.stringify(body));
}
async function readJson(request) {
  if (String(request.headers['content-type']).split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    throw Object.assign(new Error('JSON_REQUIRED'), { status: 415 });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 32768) {
      request.resume();
      throw Object.assign(new Error('BODY_TOO_LARGE'), { status: 413 });
    }
    chunks.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('INVALID_BODY');
  return data;
}
async function listen(handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise(resolve => server.close(resolve)) };
}

function routesFor() {
  return {
    mall: {
      '/quote': (body, state) => {
        const value = quote(body, fixedTime);
        if (value.status === 200 && state.variant === 'coupon-cap-legacy') {
          const discountCents = Math.min(value.discountCents, 1000);
          return normalize({ ...value, discountCents, totalCents: value.subtotalCents - discountCents });
        }
        return normalize(value);
      },
    },
    inventory: {
      '/reserve': ({ sku, quantity, onHand, reserved }, state) => {
        if (state.stock == null) state.stock = { sku, onHand, reserved, reservations: [] };
        const stock = state.stock;
        if (sku !== stock.sku || stock.onHand !== onHand || stock.reserved !== reserved) return fail(409, 'STOCK_SEED_MISMATCH');
        const used = stock.reservations.reduce((total, row) => total + row.quantity, 0);
        const result = availability({ onHand, reserved: reserved + used, requested: quantity });
        if (result.status !== 200) return normalize(result);
        if (!result.canReserve) return { status: 409, body: { code: 'INSUFFICIENT_STOCK', available: result.available } };
        const item = { id: 'RES-' + (stock.reservations.length + 1), sku, quantity };
        stock.reservations.push(item);
        return { status: 201, body: { ...item, available: result.available - quantity } };
      },
      '/allocation': ({ quantity, stock }) => {
        if (!safeCount(quantity) || !Array.isArray(stock) || !stock.every(row =>
          row && /^WH-DEMO-[A-Z]+$/.test(row.id) && Number.isSafeInteger(row.available) && row.available >= 0) ||
          new Set(stock.map(row => row.id)).size !== stock.length) return fail(422, 'INVALID_ALLOCATION');
        let remaining = quantity;
        const lines = [];
        for (const { id, available } of stock) {
          const qty = Math.min(available, remaining);
          if (qty) lines.push({ warehouse: id, quantity: qty });
          remaining -= qty;
        }
        if (remaining) return fail(409, 'NO_ALLOCATION');
        return ok({ quantity, lines });
      },
    },
    warehouse: {
      '/pick': ({ id, sku, quantity }, state) => {
        if (!state.stock?.reservations.some(row => row.id === id && row.sku === sku && row.quantity === quantity)) {
          return fail(409, 'RESERVATION_REQUIRED');
        }
        return ok({ reservationId: id, quantity, warehouse: 'WH-DEMO-EAST' });
      },
      '/consignments': ({ lines, quantity }) => {
        if (!Array.isArray(lines) || !lines.every(row => row && /^WH-DEMO-(EAST|WEST)$/.test(row.warehouse) && safeCount(row.quantity)) ||
            lines.reduce((sum, row) => sum + row.quantity, 0) !== quantity ||
            new Set(lines.map(row => row.warehouse)).size !== lines.length) return fail(409, 'INVALID_CONSIGNMENTS');
        return ok({ items: lines.map(({ warehouse, quantity }, index) => ({
          id: 'DEMO-PACK-' + (index + 1), warehouse, quantity,
          grams: quantity * 250, region: warehouse === 'WH-DEMO-EAST' ? 'local' : 'remote',
        })) });
      },
      '/inspect-return': ({ sku, condition }) => sku === 'mug' && condition === 'sealed'
        ? ok({ accepted: true, sku, disposition: 'RESTOCK' }) : fail(422, 'RETURN_REJECTED'),
    },
    fulfillment: {
      '/rate': body => normalize(rate(body)),
      '/cross-border-rate': ({ orderId, declarationId }, state) => {
        if (!state.declaration?.accepted || state.declaration.id !== declarationId || state.declaration.orderId !== orderId) {
          return fail(409, 'DECLARATION_REQUIRED');
        }
        return normalize(rate({ grams: state.declaration.grams, region: 'remote' }));
      },
    },
    orders: {
      '/confirm': ({ subtotalCents, discountCents, totalCents, currency }, state) => {
        if (![subtotalCents, discountCents, totalCents].every(n => Number.isSafeInteger(n) && n >= 0) ||
            currency !== 'CNY' || subtotalCents - discountCents !== totalCents) return fail(422, 'INCONSISTENT_QUOTE');
        const item = { id: 'SYN-QUOTE-ORDER-01', totalCents, currency };
        state.order = item;
        return { status: 201, body: item };
      },
      '/plan': ({ sku, quantity }) => sku === 'mug' && safeCount(quantity)
        ? ok({ id: 'SYN-ORDER-SPLIT-001', sku, quantity }) : fail(422, 'INVALID_ORDER'),
      '/returnable': ({ order }) => order === 'SYN-RETURN-001'
        ? ok({ id: order, sku: 'mug', capturedCents: 2000, previouslyRefundedCents: 200, currency: 'CNY' })
        : fail(404, 'UNKNOWN_ORDER'),
      '/export': ({ order }) => order === 'SYN-EXPORT-001'
        ? ok({ id: order, sku: 'mug', grams: 1500, customsCents: 5000, route: 'DEMO-CROSS-BORDER' })
        : fail(404, 'UNKNOWN_ORDER'),
      '/statement': ({ statement, merchant }) => statement === 'SYN-STMT-001' && merchant === 'SYN-MERCHANT-01'
        ? ok({ id: statement, merchant, salesCents: 65000, returnedCents: 5000, shippingCents: 2500,
          commissionBps: 500, currency: 'CNY' }) : fail(404, 'UNKNOWN_STATEMENT'),
    },
    ledger: {
      '/refund': ({ order, inspection }, state) => {
        if (order?.id !== 'SYN-RETURN-001' || inspection?.accepted !== true ||
            inspection.sku !== order.sku || order.currency !== 'CNY' ||
            !Number.isSafeInteger(order.capturedCents) || !Number.isSafeInteger(order.previouslyRefundedCents) ||
            order.previouslyRefundedCents < 0 || order.previouslyRefundedCents > order.capturedCents) {
          return fail(409, 'REFUND_NOT_AUTHORISED');
        }
        const fingerprint = sha({ order, inspection });
        const existing = state.refund;
        if (existing) {
          if (existing.fingerprint !== fingerprint) return fail(409, 'REFUND_BINDING_CHANGED');
          return ok({ ...existing.body, entryCount: 1 });
        }
        const body = { id: 'SYN-REFUND-001', refundedCents: order.capturedCents - order.previouslyRefundedCents,
          currency: order.currency, settlement: 'synthetic' };
        state.refund = { fingerprint, body };
        return { status: 201, body: { ...body, entryCount: 1 } };
      },
      '/settle': ({ id, merchant, salesCents, returnedCents, shippingCents, commissionBps, currency }) => {
        if (![salesCents, returnedCents, shippingCents, commissionBps].every(n => Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000_000) ||
            returnedCents > salesCents || commissionBps > 10000 || currency !== 'CNY') return fail(422, 'INVALID_STATEMENT');
        const netSales = salesCents - returnedCents;
        const commission = Math.floor(netSales * commissionBps / 10000);
        const receivable = netSales - commission - shippingCents;
        if (receivable < 0) return fail(422, 'NEGATIVE_RECEIVABLE');
        return ok({ id, merchant, netSales, commission, shippingCents, receivable, currency, settlement: 'synthetic' });
      },
    },
    merchant: {
      '/reconcile': ({ statement, netSales, commission, shippingCents, receivable, currency }) => {
        if (statement !== 'SYN-STMT-001' || currency !== 'CNY' ||
            ![netSales, commission, shippingCents, receivable].every(n => Number.isSafeInteger(n) && n >= 0) ||
            netSales - commission - shippingCents !== receivable) return fail(409, 'STATEMENT_MISMATCH');
        return ok({ reconciled: true, receivable, currency });
      },
    },
    customs: {
      '/verify-documentation': ({ order, docs }, state) => {
        if (order?.id !== 'SYN-EXPORT-001' || order.route !== 'DEMO-CROSS-BORDER' ||
            !Array.isArray(docs) || !['DEMO_INVOICE', 'DEMO_DECLARATION'].every(item => docs.includes(item))) {
          return fail(422, 'DOCUMENTS_REQUIRED');
        }
        state.declaration = { accepted: true, id: 'SYN-CUSTOMS-001', orderId: order.id, grams: order.grams };
        return ok(state.declaration);
      },
    },

  };
}

const exercises = {
  'flash-stock': async (call, seed) => {
    const results = await Promise.all(seed.requests.map(quantity => call('inventory', '/reserve',
      { sku: seed.sku, onHand: seed.onHand, reserved: seed.reserved, quantity })));
    const accepted = results.filter(row => row.status === 201), denied = results.filter(row => row.status === 409);
    const winner = accepted[0]?.body;
    const pick = winner && await call('warehouse', '/pick', winner);
    return { accepted: accepted.length, denied: denied.length, available: denied[0]?.body.available,
      pickQuantity: pick?.body.quantity, warehouse: pick?.body.warehouse };
  },
  'coupon-quote': async (call, seed) => {
    const expired = await call('mall', '/quote', { items: seed.items, coupon: seed.expiredCoupon });
    const current = await call('mall', '/quote', { items: seed.items, coupon: seed.coupon });
    const order = current.status === 200 && await call('orders', '/confirm', current.body);
    return { subtotal: current.body.subtotalCents, discount: current.body.discountCents,
      total: current.body.totalCents, expired: expired.body.code, orderTotal: order?.body.totalCents };
  },
  'multi-warehouse': async (call, seed) => {
    const order = await call('orders', '/plan', seed);
    const insufficient = await call('inventory', '/allocation', { quantity: 7, stock: seed.stock });
    const allocation = await call('inventory', '/allocation', { quantity: order.body.quantity, stock: seed.stock });
    const consignments = await call('warehouse', '/consignments', allocation.body);
    const parcels = consignments.body.items ?? [];
    const prices = await Promise.all(parcels.map(item => call('fulfillment', '/rate', item)));
    return { allocated: allocation.body.quantity, packages: parcels.length,
      originCount: new Set(parcels.map(row => row.warehouse)).size,
      deliveryCents: prices.reduce((sum, row) => sum + row.body.shippingCents, 0),
      shortage: insufficient.body.code };
  },
  'return-refund': async (call, seed) => {
    const order = (await call('orders', '/returnable', { order: seed.order })).body;
    const rejected = await call('warehouse', '/inspect-return', { sku: order.sku, condition: seed.rejectedCondition });
    const inspection = (await call('warehouse', '/inspect-return', { sku: order.sku, condition: seed.condition })).body;
    const first = await call('ledger', '/refund', { order, inspection });
    const repeat = await call('ledger', '/refund', { order, inspection });
    return { refundedCents: first.body.refundedCents, sameReceipt: first.status === 201 && repeat.status === 200 &&
      first.body.id === repeat.body.id, rejected: rejected.body.code, entryCount: repeat.body.entryCount,
      settlement: repeat.body.settlement };
  },
  'merchant-settlement': async (call, seed) => {
    const statement = (await call('orders', '/statement', seed)).body;
    const entry = (await call('ledger', '/settle', statement)).body;
    const received = (await call('merchant', '/reconcile', { ...entry, statement: statement.id })).body;
    return { netSales: entry.netSales, commission: entry.commission, receivable: received.receivable,
      reconciled: received.reconciled, currency: received.currency, settlement: entry.settlement };
  },
  'cross-border': async (call, seed) => {
    const order = (await call('orders', '/export', { order: seed.order })).body;
    const blocked = await call('customs', '/verify-documentation', { order, docs: seed.invalidDocs });
    const gated = await call('fulfillment', '/cross-border-rate', { orderId: order.id, declarationId: 'SYN-CUSTOMS-001' });
    const clearance = (await call('customs', '/verify-documentation', { order, docs: seed.validDocs })).body;
    const shipping = (await call('fulfillment', '/cross-border-rate', { orderId: order.id, declarationId: clearance.id })).body;
    return { blocked: gated.status === 409 ? blocked.body.code : 'CLEARANCE_BYPASSED',
      declarationAccepted: clearance.accepted, deliveryCents: shipping.shippingCents,
      currency: shipping.currency, network: 'loopback-only' };
  },
};

const tracePattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export async function startCommercePlatform({ evidenceDir, token = randomBytes(24).toString('hex'),
  enableLegacyCoupon = false } = {}) {
  if (typeof token !== 'string' || !/^[a-zA-Z0-9._-]{16,128}$/.test(token) ||
      (evidenceDir && !isAbsolute(evidenceDir))) throw new Error('Invalid isolated configuration');
  if (evidenceDir) await mkdir(evidenceDir, { recursive: true, mode: 0o700 });
  const internalToken = randomBytes(24).toString('hex');
  const stateByTrace = new Map(), evidence = new Map(), systems = new Map(), started = [];
  const definitions = new Map(scenarios.map(row => [row.id, row]));
  async function persist(report) {
    if (evidenceDir) {
      const path = join(evidenceDir, report.traceId + '.json');
      const tmp = path + '.' + randomUUID() + '.tmp';
      await writeFile(tmp, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600, flush: true });
      await rename(tmp, path);
    }
    evidence.set(report.traceId, report);
    if (evidence.size > 200) evidence.delete(evidence.keys().next().value);
  }
  async function stored(traceId) {
    if (evidence.has(traceId)) return evidence.get(traceId);
    if (!evidenceDir) return null;
    try {
      const data = JSON.parse(await readFile(join(evidenceDir, traceId + '.json'), 'utf8'));
      const { digest, ...payload } = data;
      if (data.traceId !== traceId || !digest || sha(payload) !== digest) return null;
      return data;
    } catch { return null; }
  }
  async function exercise(definition, variant) {
    const traceId = randomUUID(), createdAt = new Date().toISOString();
    stateByTrace.set(traceId, { variant });
    const steps = [];
    let sequence = 0;
    async function call(system, path, request) {
      const service = systems.get(system);
      if (!service || !definition.systems.includes(system)) throw new Error('Scenario outbound route not registered');
      const number = ++sequence;
      const start = performance.now();
      const response = await fetch(service.url + path, { method: 'POST', signal: AbortSignal.timeout(4000),
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + internalToken, 'x-trace-id': traceId },
        body: JSON.stringify(request) });
      const data = await response.json();
      if (response.headers.get('x-trace-id') !== traceId) throw new Error('Downstream trace mismatch');
      steps.push({ number, traceId, system, path, status: response.status, request, response: data,
        requestDigest: sha(request), responseDigest: sha(data), elapsedMs: Math.round(performance.now() - start) });
      return { status: response.status, body: data };
    }
    let observed = {};
    let error;
    try {
      observed = await exercises[definition.id](call, structuredClone(definition.seed));
    } catch (failure) {
      error = String(failure.message).slice(0, 250);
    } finally {
      stateByTrace.delete(traceId);
    }
    steps.sort((a, b) => a.number - b.number);
    const assertions = Object.entries(definition.expected).map(([key, expected]) => ({
      key, expected, actual: observed[key] ?? null, pass: expected === observed[key],
    }));
    const contacted = [...new Set(steps.map(row => row.system))];
    const scope = definition.systems.every(system => contacted.includes(system)) && contacted.length >= 2;
    const report = { scenarioId: definition.id, title: definition.title, traceId, seedVersion,
      seedDigest: sha({ seedVersion, scenarioId: definition.id, seed: definition.seed, expected: definition.expected }),
      variant, synthetic: true, status: !error && scope && assertions.every(row => row.pass) ? 'passed' : 'failed',
      createdAt, contacted, steps, assertions, observed, ...(error && { error }) };
    return { ...report, digest: sha(report) };
  }

  try {
    for (const [name, routes] of Object.entries(routesFor())) {
      const server = await listen(async (req, res) => {
        if (!authorised(req, internalToken)) return json(res, 401, { code: 'AUTH_REQUIRED' });
        const traceId = req.headers['x-trace-id'];
        const state = stateByTrace.get(traceId);
        if (!state) return json(res, 404, { code: 'TRACE_NOT_ACTIVE' });
        const route = Object.hasOwn(routes, req.url) && routes[req.url];
        if (req.method !== 'POST' || !route) return json(res, 404, { code: 'NOT_FOUND' }, traceId);
        try {
          const { status, body } = route(await readJson(req), state);
          return json(res, status, body, traceId);
        } catch (error) {
          return json(res, error.status ?? 400, { code: error.status ? error.message : 'INVALID_INPUT', system: name }, traceId);
        }
      });
      systems.set(name, server);
      started.push(server);
    }
    const service = await listen(async (req, res) => {
      if (!authorised(req, token)) return json(res, 401, { code: 'AUTH_REQUIRED' });
      const url = new URL(req.url, 'http://127.0.0.1');
      if (req.method === 'GET' && url.pathname === '/v1/scenarios') {
        return json(res, 200, { seedVersion, scenarios: scenarios.map(scenarioInfo), synthetic: true,
          availableVariants: enableLegacyCoupon ? ['candidate', 'coupon-cap-legacy'] : ['candidate'] });
      }
      const trace = /^\/v1\/traces\/([^/]+)$/.exec(url.pathname)?.[1];
      if (req.method === 'GET' && tracePattern.test(trace ?? '')) {
        const report = await stored(trace);
        return report ? json(res, 200, report, trace) : json(res, 404, { code: 'EVIDENCE_UNAVAILABLE' });
      }
      const id = /^\/v1\/scenarios\/([a-z-]+)\/run$/.exec(url.pathname)?.[1];
      const definition = definitions.get(id);
      if (req.method !== 'POST' || !definition) return json(res, 404, { code: 'NOT_FOUND' });
      if (req.headers['transfer-encoding'] || (req.headers['content-length'] && req.headers['content-length'] !== '0')) {
        return json(res, 422, { code: 'SCENARIO_USES_FIXED_SEED' });
      }
      const variant = url.searchParams.get('variant') ?? 'candidate';
      if ([...url.searchParams.keys()].some(key => key !== 'variant') || url.searchParams.getAll('variant').length > 1 ||
          (variant !== 'candidate' && !(enableLegacyCoupon && id === 'coupon-quote' && variant === 'coupon-cap-legacy'))) {
        return json(res, 422, { code: 'INVALID_VARIANT' });
      }
      if (stateByTrace.size >= 8) return json(res, 429, { code: 'LOCAL_LAB_BUSY' });
      try {
        const report = await exercise(definition, variant);
        await persist(report);
        return json(res, 200, report, report.traceId);
      } catch {
        return json(res, 500, { code: 'EVIDENCE_UNAVAILABLE' });
      }
    });
    started.push(service);
    return { url: service.url, token, close: () => Promise.all(started.map(server => server.close())) };
  } catch (error) {
    await Promise.all(started.map(server => server.close()));
    throw error;
  }
}
