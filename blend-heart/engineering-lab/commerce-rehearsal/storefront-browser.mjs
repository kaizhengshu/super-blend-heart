import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { startStorefrontChain } from './storefront-chain.mjs';

const { values } = parseArgs({ options: { out: { type: 'string' }, playwright: { type: 'string' } } });
assert.ok(values.out && isAbsolute(values.out) && values.playwright && isAbsolute(values.playwright),
  '--out 和 --playwright 需要绝对路径，后者指向已安装的 Playwright 模块或浏览器启动适配器');
const { chromium } = createRequire(import.meta.url)(values.playwright);
await mkdir(values.out, { recursive: true });
let now = 20000;
const app = await startStorefrontChain({ clock: () => now, reservationMs: 3000 });
const fault = await startStorefrontChain({ gatewayFault: 'orders-unavailable' });
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1120, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const value = text => page.getByText(text, { exact: true });
  const button = name => page.getByRole('button', { name, exact: true });
  const capture = name => page.screenshot({ path: join(values.out, 'browser-' + name + '.png') });
  const readTrace = async server =>
    (await fetch(new URL(await page.locator('#trace').getAttribute('href'), server.url))).json();
  const price = text => value(text).waitFor();
  const stock = quantity => value('可售库存：' + quantity).waitFor();
  const state = text => value('订单状态：' + text).waitFor();

  await page.goto(app.url);
  await page.getByRole('heading', { name: '机械键盘' }).waitFor();
  await price('¥129.99');
  await stock(3);

  const priceChange = await fetch(app.url + '/api/products/keyboard', {
    method: 'PATCH', headers: { Authorization: 'Bearer ' + app.adminToken, 'Content-Type': 'application/json' },
    body: JSON.stringify({ unitPriceCents: 11999, revision: 1 }),
  });
  assert.equal(priceChange.status, 200);
  await button('提交订单').click();
  await value('商品价格或版本已变化，未扣库存。请核对页面最新价格后重新下单。').waitFor();
  await price('¥119.99');
  await stock(3);
  const staleTrace = await readTrace(app);
  assert.deepEqual(staleTrace.events.map(e => e.layer), ['catalog', 'gateway', 'storefront']);
  assert.equal(staleTrace.events[0].status, 409);
  await capture('price-conflict');

  const tracked = [];
  const delayedPost = async route => {
    if (route.request().method() !== 'POST') return route.continue();
    tracked.push(JSON.parse(route.request().postData()));
    const response = await route.fetch();
    await delay(250);
    await route.fulfill({ response });
  };
  await page.route('**/api/orders', delayedPost);
  await page.getByLabel('数量',{exact:true}).fill('2');
  const point = await button('提交订单').boundingBox();
  assert.ok(point);
  await page.mouse.dblclick(point.x + point.width / 2, point.y + point.height / 2, { delay: 25 });
  await state('已预占');
  await stock(1);
  assert.equal(tracked.length, 1, 'two browser clicks must only send one new order');
  assert.equal(app.snapshot().reservations.length, 1);
  const orderTrace = await readTrace(app);
  assert.deepEqual(orderTrace.events.map(e => e.layer), ['inventory', 'catalog', 'gateway', 'storefront']);
  await button('用相同凭据重试').click();
  await value('重复请求返回原订单，未重复扣库存。').waitFor();
  await stock(1);
  assert.equal(tracked.length, 2);
  assert.equal(tracked[0].idempotencyKey, tracked[1].idempotencyKey);
  await capture('duplicate');
  await page.unroute('**/api/orders', delayedPost);

  await button('提交订单').click();
  await value('库存不足，未完成下单。').waitFor();
  const noStockTrace = await readTrace(app);
  assert.equal(noStockTrace.events.find(row => row.layer === 'inventory').status, 409);
  assert.equal(await button('用相同凭据重试').isDisabled(), true);
  await button('查询订单状态').click();
  await state('已预占');
  await button('取消并释放库存').click();
  await state('已释放');
  await stock(3);
  await capture('released');
  const releaseTrace = await readTrace(app);
  assert.deepEqual(releaseTrace.events.map(e => e.layer), ['inventory', 'catalog', 'gateway', 'storefront']);

  const lost = [];
  const lostReply = async route => {
    if (route.request().method() !== 'POST') return route.continue();
    lost.push(JSON.parse(route.request().postData()));
    const response = await route.fetch();
    assert.equal(response.status(), 201);
    await route.abort('failed');
  };
  await page.route('**/api/orders', lostReply);
  await page.getByLabel('数量',{exact:true}).fill('1');
  await button('提交订单').click();
  await value('暂未确认是否下单成功。请使用相同凭据重试，避免重复预占。').waitFor();
  assert.equal(await button('提交订单').isDisabled(), true);
  assert.equal(app.snapshot().reservations.filter(x => x.state === 'reserved').length, 1);
  await page.unroute('**/api/orders', lostReply);
  await page.route('**/api/orders', delayedPost);
  await page.reload();
  await value('上次请求尚未确认，请使用相同凭据重试。').waitFor();
  assert.equal(await button('提交订单').isDisabled(), true);
  await button('用相同凭据重试').click();
  await value('重复请求返回原订单，未重复扣库存。').waitFor();
  await stock(2);
  assert.equal(tracked.at(-1).idempotencyKey, lost[0].idempotencyKey);
  assert.equal(app.snapshot().reservations.filter(x => x.state === 'reserved').length, 1);
  await page.unroute('**/api/orders', delayedPost);

  now += 3000;
  await button('查询订单状态').click();
  await state('已过期');
  await stock(3);
  assert.equal(await button('取消并释放库存').isDisabled(), true);
  await capture('expired');

  await page.goto(fault.url);
  await stock(3);
  await button('提交订单').click();
  await value('网关暂不可用，未派发给商品或库存。').waitFor();
  const faultTrace = await readTrace(fault);
  assert.deepEqual(faultTrace.events.map(e => e.layer), ['gateway', 'storefront']);
  assert.equal(faultTrace.events[0].status, 503);
  assert.equal(fault.snapshot().reservations.length, 0);
  assert.deepEqual(errors, []);
  await writeFile(join(values.out, 'browser-evidence.json'), JSON.stringify({
    title: 'Chromium 商品页操作真实闭环',
    flow: ['所见旧价被拒绝且未占库存', '双击只创建一个请求与订单', '显式重试沿用原键不重复预占', '另一订单库存不足',
      '取消后库存恢复', '已受理但响应丢失后刷新仍只用原键', '预占过期重新释放', '网关 503 无副作用'],
    staleTrace, orderTrace, noStockTrace, releaseTrace, faultTrace, errors,
  }, null, 2));
  console.log('PASS Chromium browser E2E ' + values.out);
} finally {
  await browser?.close();
  await fault.close();
  await app.close();
}
