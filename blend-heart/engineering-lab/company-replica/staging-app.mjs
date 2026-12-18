import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';

const skuQuery = 'SELECT unit_price_cents AS unitPriceCents FROM products WHERE sku = ?';
const couponQuery = 'SELECT minimum_cents AS minimumCents, percent_off AS percentOff, cap_cents AS capCents FROM coupons WHERE code = ?';
const MAX_BODY = 16384;

export function computeQuote(subtotalCents, {minimumCents,percentOff,capCents}) {
  if (subtotalCents < minimumCents) return {minimumCents};
  const discountCents = Math.min(capCents, Math.floor(subtotalCents * percentOff / 100));
  return {subtotalCents,discountCents,totalCents:subtotalCents-discountCents};
}

async function readBody(request) {
  const type = String(request.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
  if (type !== 'application/json') throw Object.assign(new Error('JSON_REQUIRED'), { status: 415 });
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > MAX_BODY) {
      request.resume();
      throw Object.assign(new Error('BODY_TOO_LARGE'), { status: 413 });
    }
    chunks.push(chunk);
  }
  let result;
  try { result = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('INVALID_JSON'), { status: 400 }); }
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw Object.assign(new Error('INVALID_JSON'), { status: 400 });
  }
  return result;
}

export async function startStaging({ build, cap, log, pricing }) {
  if (typeof build !== 'string' || !/^[a-zA-Z0-9._:-]{1,128}$/.test(build) ||
      !Number.isSafeInteger(cap) || cap<1 || cap>1000000 || typeof log !== 'function') {
    throw new TypeError('build, positive integer cap, and log callback are required');
  }
  const params=pricing||{products:[['keyboard',12999],['mug',2599]],coupon:'SAVE10',minimumCents:5000,percentOff:10};
  if(!Array.isArray(params.products)||params.products.length<1||params.products.length>20||
    params.products.some(row=>!Array.isArray(row)||row.length!==2||typeof row[0]!=='string'||!/^[a-z0-9-]{1,40}$/.test(row[0])||!Number.isSafeInteger(row[1])||row[1]<1||row[1]>10000000)||
    new Set(params.products.map(row=>row[0])).size!==params.products.length||
    typeof params.coupon!=='string'||!/^[A-Z0-9]{1,32}$/.test(params.coupon)||
    !Number.isSafeInteger(params.minimumCents)||params.minimumCents<0||!Number.isInteger(params.percentOff)||params.percentOff<1||params.percentOff>100)
    throw new TypeError('价格夹具不合法');
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE products (sku TEXT PRIMARY KEY NOT NULL, unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents > 0)) STRICT;
    CREATE TABLE coupons (code TEXT PRIMARY KEY NOT NULL, minimum_cents INTEGER NOT NULL,
      percent_off INTEGER NOT NULL, cap_cents INTEGER NOT NULL) STRICT;
  `);
  const seedProduct = db.prepare('INSERT INTO products(sku, unit_price_cents) VALUES (?, ?)');
  for (const product of params.products) seedProduct.run(...product);
  db.prepare('INSERT INTO coupons(code, minimum_cents, percent_off, cap_cents) VALUES (?, ?, ?, ?)')
    .run(params.coupon,params.minimumCents,params.percentOff,cap);
  const lookupSku = db.prepare(skuQuery);
  const lookupCoupon = db.prepare(couponQuery);

  const server = createServer(async (request, response) => {
    const traceHeader = request.headers['x-trace-id'];
    const requestBuildHeader = request.headers['x-build'];
    const traceId = typeof traceHeader === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(traceHeader)
      ? traceHeader : randomUUID();
    const requestBuild = typeof requestBuildHeader === 'string' &&
      /^[a-zA-Z0-9._:-]{1,128}$/.test(requestBuildHeader) ? requestBuildHeader : null;
    const base = { traceId, build, requestBuild };
    const audit = (kind, event, details = {}) => log({ ...base, kind, event, ...details });
    const send = (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json; charset=utf-8',
        'x-trace-id': traceId, 'x-build': build, 'cache-control': 'no-store' });
      response.end(JSON.stringify(body));
    };
    const readProduct = sku => {
      const row = lookupSku.get(sku);
      audit('sql', 'products.select', { query: skuQuery, template: skuQuery, rows: Number(!!row) });
      return row;
    };
    const isSku = sku => typeof sku === 'string' && /^[a-z0-9-]{1,40}$/.test(sku);
    try {
      if (request.method === 'GET' && request.url === '/healthz') {
        return send(200, { ready: true, status: 'ok', build });
      }
      const event = request.url === '/api/products/lookup' ? 'products.lookup' :
        request.url === '/api/checkout/quote' ? 'checkout.quote' : null;
      if (request.method !== 'POST' || !event) return send(404, { code: 'NOT_FOUND' });
      const reject = (status, code, extra = {}) => {
        audit('business', event, { outcome: 'rejected', status, code, ...extra });
        return send(status, { code, ...extra });
      };
      if (requestBuild !== null && requestBuild !== build) return reject(409, 'BUILD_MISMATCH');
      let body;
      try { body = await readBody(request); }
      catch (error) { return reject(error.status ?? 400, error.message); }
      const { sku } = body;
      if (!isSku(sku)) return reject(400, 'INVALID_SKU');
      if (event === 'products.lookup') {
        const row = readProduct(sku);
        if (!row) return reject(404, 'PRODUCT_NOT_FOUND');
        const result = { sku, unitPriceCents: row.unitPriceCents };
        audit('business', event, { outcome: 'accepted', status: 200, ...result });
        return send(200, result);
      }
      const { quantity, coupon } = body;
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 20) return reject(400, 'INVALID_QUANTITY');
      if (typeof coupon !== 'string' || !/^[A-Z0-9]{1,32}$/.test(coupon)) return reject(400, 'INVALID_COUPON');
      const row = readProduct(sku);
      if (!row) return reject(404, 'PRODUCT_NOT_FOUND');
      const promo = lookupCoupon.get(coupon);
      audit('sql', 'coupons.select', { query: couponQuery, template: couponQuery, rows: Number(!!promo) });
      if (!promo) return reject(422, 'COUPON_UNKNOWN');
      const subtotalCents = quantity * row.unitPriceCents;
      const result = computeQuote(subtotalCents,promo);
      if ('minimumCents' in result) return reject(422,'COUPON_MINIMUM',result);
      audit('business', event, { outcome: 'accepted', status: 200, sku, quantity, ...result });
      return send(200, result);
    } catch {
      if (!response.headersSent) send(500, { code: 'INTERNAL_ERROR' });
      else response.end();
    }
  });
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  } catch (error) {
    db.close();
    throw error;
  }
  const url = 'http://127.0.0.1:' + server.address().port;
  let closing;
  return { url, close: () => closing ??= new Promise((resolve, reject) => {
    server.close(error => {
      db.close();
      if (error) reject(error);
      else resolve();
    });
    server.closeIdleConnections();
  }) };
}
