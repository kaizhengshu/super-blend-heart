import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';

const ref = /^[0-9a-f-]{36}$/;
const skuPattern = /^(keyboard|mug)$/;
const keyPattern = /^[a-zA-Z0-9_-]{8,80}$/;
const origin = 'http://127.0.0.1';
const ok = (body, status = 200) => ({ status, body });
const fail = (status, code, extra = {}) => ({ status, body: { code, ...extra } });
const authMatch = (header, token) => {
  const a = Buffer.from(String(header ?? ''));
  const b = Buffer.from('Bearer ' + token);
  return a.length === b.length && timingSafeEqual(a, b);
};

async function readJson(request) {
  const type = String(request.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase();
  if (type !== 'application/json') throw Object.assign(new Error('JSON_REQUIRED'), { status: 415 });
  const chunks = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 8192) {
      request.resume();
      throw Object.assign(new Error('BODY_TOO_LARGE'), { status: 413 });
    }
    chunks.push(chunk);
  }
  const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('INVALID_BODY');
  return body;
}
// Normalize duplicate lines before limits, version checks and idempotency.
function cartLines(raw,{withRevision=true}={}){
  if(!Array.isArray(raw)||raw.length<1||raw.length>20)return null;
  const rows=new Map();
  for(const row of raw){
    if(!row||typeof row!=='object'||Array.isArray(row)||
      Object.keys(row).some(k=>!(withRevision?['sku','quantity','revision']:['sku','quantity']).includes(k))||
      typeof row.sku!=='string'||!skuPattern.test(row.sku)||!Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>20||
      withRevision&&(!Number.isSafeInteger(row.revision)||row.revision<1))return null;
    const prior=rows.get(row.sku);
    if(prior&&prior.revision!==row.revision)return null;
    const quantity=(prior?.quantity||0)+row.quantity;
    if(quantity>20)return null;
    rows.set(row.sku,{sku:row.sku,quantity,...(withRevision&&{revision:row.revision})});
  }
  return [...rows.values()].sort((a,b)=>a.sku.localeCompare(b.sku));
}
function send(response, result, traceId) {
  response.writeHead(result.status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    ...(traceId && { 'X-Trace-ID': traceId }) });
  response.end(JSON.stringify(result.body));
}
async function listen(handler) {
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: origin + ':' + server.address().port, close: () => new Promise(resolve => server.close(resolve)) };
}
function html(response) {
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" });
  response.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>融核商城 · 商品与下单演练</title><style>
*{box-sizing:border-box}body{font:16px system-ui,sans-serif;background:#f5f7fb;color:#182232;margin:0}main{width:min(900px,calc(100% - 2rem));margin:2rem auto}
.bus{font-size:.9rem;color:#456173}h1{margin:.4rem 0}section{background:#fff;border:1px solid #dce3ed;border-radius:14px;padding:1.4rem;margin:1rem 0}
label{display:block;margin:.5rem 0}button,select,input{font:inherit;border-radius:8px;border:1px solid #9cb0c3;padding:.55rem .8rem;margin:.25rem}
button{background:#135aa0;color:white;cursor:pointer}button:not(.primary){background:#edf5fe;color:#19466e}button:disabled{opacity:.55}
#price{font-size:1.8rem;color:#164d85;font-weight:700}a{color:#174e80}.mono{font-family:ui-monospace,monospace;overflow-wrap:anywhere}
</style><main>
<p class="bus">融核研发演练 / 合成业务 · 不付款、不发货</p><h1>商品详情与下单</h1>
<p>本地四层链路：商城 C 端 → 网关 → 商品基础 → 库存</p>
<section aria-labelledby="product-heading"><h2 id="product-heading">查看商品</h2>
<label for="sku">商品</label><select id="sku"><option value="keyboard">机械键盘</option><option value="mug">陶瓷杯</option></select><button id="refresh" type="button">刷新库存</button>
<h3 id="product-title">读取中</h3><p id="description"></p><p id="price"></p><p id="stock"></p></section>
<section aria-labelledby="order-heading"><h2 id="order-heading">模拟下单</h2>
<form id="checkout"><label for="quantity">数量</label><input id="quantity" type="number" min="1" max="20" value="1" required>
<button id="order" class="primary">提交订单</button><button id="repeat" type="button" disabled>用相同凭据重试</button></form>
<p id="message" role="status" aria-live="polite"></p><p id="result" class="mono"></p>
<button id="lookup" type="button" disabled>查询订单状态</button><button id="cancel" type="button" disabled>取消并释放库存</button>
<p><a id="trace" href="#" target="_blank" rel="noopener" hidden>查看本次请求的四层 Trace</a></p></section>
<details><summary>多商品下单 · 整单预占</summary>
<section aria-labelledby="cart-heading"><h2 id="cart-heading">购物车</h2><p>只要一件商品缺货，整单都不会占用库存。</p>
<form id="cart"><label for="cart-keyboard">机械键盘数量</label><input id="cart-keyboard" type="number" min="0" max="20" value="1" required>
<label for="cart-mug">陶瓷杯数量</label><input id="cart-mug" type="number" min="0" max="20" value="1" required>
<button id="cart-quote" type="button">核对商品价格</button><p id="cart-prices"></p>
<button id="cart-submit" class="primary" disabled>确认整单预占</button><button id="cart-retry" type="button" disabled>按原凭据核对</button>
<button id="cart-lookup" type="button" disabled>核对订单状态</button><button id="cart-cancel" type="button" disabled>取消购物车订单</button></form>
<p id="cart-message" role="status"></p><a id="cart-trace" href="#" target="_blank" rel="noopener" hidden>查看购物车 Trace</a></section></details>
</main><script>
const at=id=>document.getElementById(id);
const fmt=cents=>'¥'+(cents/100).toFixed(2);
let previous, orderId, lastOrderState, viewedProduct, detailSequence=0;
let busy=false, retryable=false, uncertain=false;
const pendingKey='bh-storefront-pending-order-v1';
function keepPending(value){try{if(value)sessionStorage.setItem(pendingKey,JSON.stringify(value));else sessionStorage.removeItem(pendingKey);}catch{}}
try{
 const stored=JSON.parse(sessionStorage.getItem(pendingKey)||'null');
 if(stored?.idempotencyKey){previous=stored;at('sku').value=stored.sku;at('quantity').value=stored.quantity;
   retryable=true;uncertain=true;at('message').textContent='上次请求尚未确认，请使用相同凭据重试。';}
}catch{}
function controls(){
 at('checkout').setAttribute('aria-busy',String(busy));
 at('order').disabled=busy||uncertain||viewedProduct?.sku!==at('sku').value;
 at('repeat').disabled=busy||!retryable;
 at('lookup').disabled=busy||uncertain||!orderId;
 at('cancel').disabled=busy||uncertain||lastOrderState!=='reserved';
 at('sku').disabled=busy||uncertain;
 at('quantity').disabled=busy||uncertain;
 at('refresh').disabled=busy||uncertain;
}
const stateText={reserved:'已预占',released:'已释放',expired:'已过期'};
const errors={OUT_OF_STOCK:'库存不足，未完成下单。',INVALID_ORDER:'网关拒绝了无效的下单请求。',PRODUCT_VERSION_CHANGED:'商品价格或版本已变化，未扣库存。请核对页面最新价格后重新下单。',
IDEMPOTENCY_CONFLICT:'同一个请求凭据不能对应不同商品或数量。',GATEWAY_UNAVAILABLE:'网关暂不可用，未派发给商品或库存。',ORDER_NOT_FOUND:'没有找到该订单。'};
function displayTrace(trace){if(trace){at('trace').href='/api/traces/'+trace;at('trace').hidden=false;}}
async function api(path, init) {
 const response=await fetch(path,{...init,signal:AbortSignal.timeout(10000)}); const data=await response.json(); return {response,data,trace:response.headers.get('x-trace-id')};
}
async function detail(showTrace=true){
 const selected=at('sku').value,sequence=++detailSequence;
 const {response,data,trace}=await api('/api/products/'+selected);
 if(sequence!==detailSequence||selected!==at('sku').value)return;
 if(showTrace)displayTrace(trace);
 if(!response.ok)throw Error(data.code);
 viewedProduct=data;
 at('product-title').textContent=data.name;at('description').textContent=data.description;
 at('price').textContent=fmt(data.unitPriceCents);at('stock').textContent='可售库存：'+data.available;controls();
}
function display(order, replay){
 orderId=order.id;lastOrderState=order.state;controls();
 at('message').textContent=replay?'重复请求返回原订单，未重复扣库存。': '订单状态：'+(stateText[order.state]||order.state);
 at('result').textContent=order.id+' · '+order.quantity+' 件 · '+fmt(order.totalCents)+' · '+(stateText[order.state]||order.state);
}
async function order(retry){
 if(!retry){
   if(viewedProduct?.sku!==at('sku').value){at('message').textContent='请等商品价格加载后再下单。';return;}
   previous={sku:viewedProduct.sku,revision:viewedProduct.revision,quantity:Number(at('quantity').value),
     idempotencyKey:crypto.randomUUID().replaceAll('-','')};
 }
 retryable=true;keepPending(previous);
 let result;
 try{
   result=await api('/api/orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(previous)});
 }catch{
   uncertain=true;
   at('message').textContent='暂未确认是否下单成功。请使用相同凭据重试，避免重复预占。';return;
 }
 const {response,data,trace}=result;
 displayTrace(trace);
 if(response.status>=500&&data.code!=='GATEWAY_UNAVAILABLE'){
   uncertain=true;
   at('message').textContent='暂未确认是否下单成功。请使用相同凭据重试，避免重复预占。';return;
 }
 uncertain=false;keepPending(null);
 if(!response.ok){
   retryable=data.code==='GATEWAY_UNAVAILABLE';
   if(data.code==='PRODUCT_VERSION_CHANGED'||data.code==='OUT_OF_STOCK')await detail(false);
   at('message').textContent=errors[data.code]||data.code;return;
 }
 display(data.order,data.replayed);
 await detail(false);
}
async function mutate(method){
 const {response,data,trace}=await api('/api/orders/'+orderId,{method});
 displayTrace(trace);
 if(!response.ok){at('message').textContent=errors[data.code]||data.code;return;}
 display(data.order);
 await detail(false);
}
const guarded=action=>async()=>{try{await action()}catch(e){at('message').textContent='请求未完成：'+e.message}};
const singleFlight=(action,available)=>async()=>{if(busy||!available())return;busy=true;controls();
 try{await guarded(action)()}finally{busy=false;controls();}};
at('checkout').addEventListener('submit',event=>{event.preventDefault();
 singleFlight(()=>order(false),()=>!uncertain&&viewedProduct?.sku===at('sku').value)()});
at('repeat').addEventListener('click',singleFlight(()=>order(true),()=>retryable));
at('lookup').addEventListener('click',singleFlight(()=>mutate('GET'),()=>!uncertain&&!!orderId));
at('cancel').addEventListener('click',singleFlight(()=>mutate('DELETE'),()=>!uncertain&&lastOrderState==='reserved'));
at('sku').addEventListener('change',()=>{
 viewedProduct=undefined;controls();guarded(detail)();
});
at('refresh').addEventListener('click',guarded(detail));controls();guarded(detail)();
let cartBusy=false,cartQuote=null,cartOrder=null,cartPending=null;
const cartKey='bh-storefront-pending-cart-v1', cartOrderKey='bh-storefront-latest-cart-v1';
function saveCartOrder(order){
 cartOrder=order;
 try{if(order)sessionStorage.setItem(cartOrderKey,JSON.stringify({id:order.id,state:order.state}));else sessionStorage.removeItem(cartOrderKey);}catch{}
}
try{const pending=JSON.parse(sessionStorage.getItem(cartKey)||'null');if(pending?.idempotencyKey)cartPending=pending;}catch{}
try{const stored=JSON.parse(sessionStorage.getItem(cartOrderKey)||'null');if(stored?.id)cartOrder=stored;}catch{}
const announce=text=>at('cart-message').textContent=text;
if(cartPending)announce('上次整单状态未确认，请按原凭据核对。');
else if(cartOrder?.state==='reserved')announce('已恢复上次整单，请先核对状态或取消。');
function cartControls(){
 at('cart').setAttribute('aria-busy',String(cartBusy));
 for(const id of ['cart-keyboard','cart-mug','cart-quote'])at(id).disabled=cartBusy||!!cartPending;
 at('cart-submit').disabled=cartBusy||!!cartPending||!cartQuote||cartOrder?.state==='reserved';
 at('cart-retry').disabled=cartBusy||!cartPending;
 at('cart-cancel').disabled=cartBusy||!!cartPending||cartOrder?.state!=='reserved';
 at('cart-lookup').disabled=cartBusy||!!cartPending||!cartOrder?.id;
}
const cartAction=fn=>async()=>{if(cartBusy)return;cartBusy=true;cartControls();try{await fn()}
 catch(e){announce(cartPending?'本次整单尚未确认，请按原凭据核对。':'请求未完成，请重试。');}
 finally{cartBusy=false;cartControls();}};
function invalidateQuote(){cartQuote=null;at('cart-prices').textContent='';cartControls();}
for(const sku of ['keyboard','mug'])at('cart-'+sku).addEventListener('input',invalidateQuote);
at('cart-quote').addEventListener('click',cartAction(async()=>{
 invalidateQuote();
 const quantities=['keyboard','mug'].map(sku=>({sku,quantity:Number(at('cart-'+sku).value),field:at('cart-'+sku)}));
 const invalid=quantities.find(l=>!l.field.validity.valid||!Number.isInteger(l.quantity));
 if(invalid){announce('每种商品请输入 0 到 20 的整数。');at('cart-'+invalid.sku).focus();return;}
 const items=quantities.filter(l=>l.quantity>0).map(({sku,quantity})=>({sku,quantity}));
 if(!items.length){announce('请选择至少一种商品。');return;}
 const prices=await Promise.all(items.map(async l=>{
   const {response,data}=await api('/api/products/'+l.sku);
   if(!response.ok)throw Error('READ_PRODUCT_FAILED');
   return {...l,name:data.name,price:data.unitPriceCents,revision:data.revision,available:data.available};
 }));
 cartQuote=prices.map(({sku,quantity,revision})=>({sku,quantity,revision}));
 at('cart-prices').textContent=prices.map(p=>p.name+' × '+p.quantity+'，单价 '+fmt(p.price)+'（可售 '+p.available+'）').join('；')+
   '。合计 '+fmt(prices.reduce((n,p)=>n+p.quantity*p.price,0))+'。';
 announce('请核对价格后确认。');
}));
function cartTrace(trace){if(trace){const l=at('cart-trace');l.href='/api/traces/'+trace;l.hidden=false;}}
async function placeCart(){
 const {response,data,trace}=await api('/api/cart-orders',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(cartPending)});
 cartTrace(trace);
 if(response.status>=500&&data.code!=='GATEWAY_UNAVAILABLE'){announce('整单结果未确认，请按原凭据核对。');return;}
 cartPending=null;try{sessionStorage.removeItem(cartKey)}catch{}
 if(!response.ok){
   if(data.code==='GATEWAY_UNAVAILABLE'){announce('网关未受理整单，没有占用库存；恢复后可重新提交。');return;}
   invalidateQuote();
   announce(data.code==='CART_OUT_OF_STOCK'?'至少一项缺货，整单未占用库存。':data.code==='CART_PRODUCT_VERSION_CHANGED'?'商品已改价，整单未预占；请重新核对价格。':'未受理整单，请核对商品和数量。');return;
 }
 saveCartOrder(data.order);invalidateQuote();
 announce((data.replayed?'已取回原单：':'整单已预占：')+data.order.lines.length+' 种商品，'+fmt(data.order.totalCents)+'。');
}
at('cart').addEventListener('submit',event=>{event.preventDefault();
 if(cartPending||!cartQuote||cartBusy||cartOrder?.state==='reserved')return;
 cartPending={lines:cartQuote,idempotencyKey:crypto.randomUUID().replaceAll('-','')};
 try{sessionStorage.setItem(cartKey,JSON.stringify(cartPending));}catch{} cartAction(placeCart)();
});
at('cart-retry').addEventListener('click',cartAction(placeCart));
async function cartStatus(method){
 const {response,data,trace}=await api('/api/cart-orders/'+cartOrder.id,{method});
 cartTrace(trace);
 if(!response.ok){
   if(data.code==='ORDER_NOT_FOUND'){saveCartOrder(null);announce('本次演练环境找不到之前的订单，请核对是否重启过。');return;}
   throw Error('CART_STATUS_FAILED');
 }
 saveCartOrder(data.order);
 announce((method==='DELETE'&&data.order.state==='released')?'整单已取消，已释放本次各商品库存。':'整单状态：'+(stateText[data.order.state]||data.order.state));
}
at('cart-lookup').addEventListener('click',cartAction(()=>cartStatus('GET')));
at('cart-cancel').addEventListener('click',cartAction(()=>cartStatus('DELETE')));
cartControls();
</script></html>`);
}

export async function startStorefrontChain({ reservationMs = 120000, clock = Date.now, gatewayFault } = {}) {
  if (!Number.isSafeInteger(reservationMs) || reservationMs <= 0 || typeof clock !== 'function' ||
      (gatewayFault !== undefined && gatewayFault !== 'orders-unavailable')) {
    throw new Error('Invalid isolated chain configuration');
  }
  const token = randomBytes(24).toString('hex'), adminToken = randomBytes(24).toString('hex');
  const services = [], traces = new Map(), holds = new Map(), orders = new Map(), keyToOrder = new Map();
  const products = new Map([
    ['keyboard', { sku: 'keyboard', name: '机械键盘', description: '合成演练商品：低延迟有线键盘，库存有限。', unitPriceCents: 12999, revision: 1 }],
    ['mug', { sku: 'mug', name: '陶瓷杯', description: '合成演练商品：可用于库存、重复下单与取消验证。', unitPriceCents: 2599, revision: 1 }],
  ]);
  const capacity = { keyboard: 3, mug: 4 };
  const started = service => { services.push(service); return service; };
  const orderPath = /^\/orders\/([0-9a-f-]{36})$/;
  const productPath = /^\/products\/(keyboard|mug)$/;
  const positive = value => Number.isSafeInteger(value) && value >= 1 && value <= 20;

  function expire() {
    for (const hold of holds.values()) {
      if (hold.state === 'reserved' && hold.expiresAt <= clock()) hold.state = 'expired';
    }
  }
  function stock(sku) {
    expire();
    return capacity[sku] - [...holds.values()].filter(hold => hold.sku === sku && hold.state === 'reserved')
      .reduce((units, hold) => units + hold.quantity, 0);
  }
  function addTrace(traceId, layer, method, path, status, code) {
    const trace = traces.get(traceId);
    if (trace) trace.events.push({ seq: trace.events.length + 1, traceId, layer, method, path, status, ...(code && { code }) });
  }
  function startTrace() {
    const id = randomUUID();
    traces.set(id, { traceId: id, synthetic: true, events: [] });
    if (traces.size > 300) traces.delete(traces.keys().next().value);
    return id;
  }
  async function call(url, path, method, traceId, body) {
    const response = await fetch(url + path, { method, signal: AbortSignal.timeout(6000), headers: {
      Authorization: 'Bearer ' + token, 'X-Trace-ID': traceId, ...(body && { 'Content-Type': 'application/json' }),
    }, ...(body && { body: JSON.stringify(body) }) });
    if (response.headers.get('x-trace-id') !== traceId) throw Error('TRACE_MISMATCH');
    return ok(await response.json(), response.status);
  }
  function internal(layer, handler) {
    return async (request, response) => {
      const traceId = request.headers['x-trace-id'];
      if (!authMatch(request.headers.authorization, token) || !traces.has(traceId)) return send(response, fail(401, 'CHAIN_ONLY'));
      let result;
      try {
        const data = ['POST', 'PATCH'].includes(request.method) ? await readJson(request) : undefined;
        result = await handler(request.method, request.url, data, traceId);
      } catch (error) {
        result = fail(error.status ?? (error instanceof SyntaxError ? 400 : 502),
          error.status ? error.message : error instanceof SyntaxError ? 'INVALID_JSON' : 'DEPENDENCY_FAILED');
      }
      addTrace(traceId, layer, request.method, request.url, result.status, result.body.code);
      return send(response, result, traceId);
    };
  }
  // Separate indexes; all cart line checks and writes run in one synchronous inventory turn.
  const carts=new Map(), cartOrders=new Map(), cartKeys=new Map();
  const reservationLines=lines=>lines.map(({sku,quantity})=>({sku,quantity}));
  const sameLines=(a,b)=>JSON.stringify(reservationLines(a))===JSON.stringify(reservationLines(b));
  const cartPath=/^\/cart-orders\/([0-9a-f-]{36})$/;
  try {
    const inventory = started(await listen(internal('inventory', (method, path, body) => {
      const match = productPath.exec(path);
      if (method === 'GET' && match) return ok({ sku: match[1], available: stock(match[1]) });
      if (method === 'POST' && path === '/reservations') {
        if (!ref.test(body.id ?? '') || !skuPattern.test(body.sku ?? '') || !positive(body.quantity)) return fail(422, 'INVALID_RESERVATION');
        const previous = holds.get(body.id);
        if (previous) return previous.sku === body.sku && previous.quantity === body.quantity
          ? ok({ ...previous }) : fail(409, 'RESERVATION_CONFLICT');
        const available = stock(body.sku);
        if (available < body.quantity) return fail(409, 'OUT_OF_STOCK', { available });
        const hold = { id: body.id, sku: body.sku, quantity: body.quantity, state: 'reserved',
          expiresAt: clock() + reservationMs };
        holds.set(hold.id, hold);
        return ok({ ...hold }, 201);
      }
      if(method==='POST'&&path==='/cart-reservations'){
        const lines=cartLines(body.lines,{withRevision:false});
        if(!ref.test(body.id??'')||!lines||carts.has(body.id))return fail(409,'INVALID_CART_RESERVATION');
        const missing=lines.map(line=>({...line,available:stock(line.sku)})).filter(line=>line.quantity>line.available);
        if(missing.length)return fail(409,'CART_OUT_OF_STOCK',{missing});
        const expiresAt=clock()+reservationMs;
        const parts=lines.map(line=>({...line,id:randomUUID(),state:'reserved',expiresAt}));
        for(const part of parts)holds.set(part.id,part);
        carts.set(body.id,parts);
        return ok({state:'reserved',expiresAt},201);
      }
      const cartId=/^\/cart-reservations\/([0-9a-f-]{36})$/.exec(path)?.[1];
      if(cartId&&['GET','DELETE'].includes(method)){
        expire();
        const parts=carts.get(cartId);
        if(!parts)return fail(404,'ORDER_NOT_FOUND');
        if(method==='DELETE')for(const part of parts)if(part.state==='reserved')part.state='released';
        return ok({state:parts[0].state,expiresAt:parts[0].expiresAt,lines:reservationLines(parts)});
      }
      const holdId = /^\/reservations\/([0-9a-f-]{36})$/.exec(path)?.[1];
      if (holdId && ['GET','DELETE'].includes(method)) {
        expire();
        const hold = holds.get(holdId);
        if (!hold) return fail(404, 'ORDER_NOT_FOUND');
        if (method === 'DELETE' && hold.state === 'reserved') hold.state = 'released';
        return ok({ ...hold });
      }
      return fail(404, 'NOT_FOUND');
    })));
    const catalog = started(await listen(internal('catalog', async (method, path, body, traceId) => {
      const match = productPath.exec(path);
      if (method === 'GET' && match) {
        const product = products.get(match[1]);
        const response = await call(inventory.url, '/products/' + product.sku, 'GET', traceId);
        return response.status === 200 ? ok({ ...product, available: response.body.available }) : response;
      }
      if (method === 'PATCH' && match) {
        if (!Number.isSafeInteger(body.unitPriceCents) || body.unitPriceCents < 1 || body.unitPriceCents > 999999 ||
            !Number.isSafeInteger(body.revision)) return fail(422, 'INVALID_PRODUCT_CHANGE');
        const product = products.get(match[1]);
        if (product.revision !== body.revision) return fail(409, 'PRODUCT_VERSION_CHANGED', { revision: product.revision });
        const updated = { ...product, unitPriceCents: body.unitPriceCents, revision: product.revision + 1 };
        products.set(match[1], updated);
        return ok(updated);
      }
      if (method === 'POST' && path === '/orders') {
        const { sku, quantity, idempotencyKey, revision } = body;
        const known = keyToOrder.get(idempotencyKey);
        if (known) {
          if (known.sku !== sku || known.quantity !== quantity || known.revision !== revision) return fail(409, 'IDEMPOTENCY_CONFLICT');
          const prior = await known.operation;
          if (prior.status !== 201) return prior;
          const hold = await call(inventory.url, '/reservations/' + prior.body.order.id, 'GET', traceId);
          if (hold.status !== 200) return hold;
          return ok({ order: { ...prior.body.order, state: hold.body.state }, replayed: true });
        }
        const product = products.get(sku);
        if (!product) return fail(404, 'UNKNOWN_SKU');
        if (revision !== undefined && revision !== product.revision) {
          return fail(409, 'PRODUCT_VERSION_CHANGED', { revision: product.revision, unitPriceCents: product.unitPriceCents });
        }
        const id = randomUUID();
        const operation = (async () => {
          const reservation = await call(inventory.url, '/reservations', 'POST', traceId, { id, sku, quantity });
          if (reservation.status !== 201) return reservation;
          const { state, expiresAt } = reservation.body;
          const order = { id, sku, quantity, currency: 'CNY', unitPriceCents: product.unitPriceCents,
            productRevision: product.revision, totalCents: product.unitPriceCents * quantity, state, expiresAt, synthetic: true };
          orders.set(id, order);
          return ok({ order, replayed: false }, 201);
        })();
        keyToOrder.set(idempotencyKey, { sku, quantity, revision, operation });
        return operation;
      }
      if(method==='POST'&&path==='/cart-orders'){
        const lines=cartLines(body.lines);
        if(!lines)return fail(422,'INVALID_CART_ORDER');
        const fingerprint=JSON.stringify(lines), known=cartKeys.get(body.idempotencyKey);
        const register=(entry,held)=>{
          const order={id:entry.id,lines:entry.snapshot.map(({currentRevision,...line})=>line),currency:'CNY',
            totalCents:entry.snapshot.reduce((total,line)=>total+line.unitPriceCents*line.quantity,0),
            state:held.state,expiresAt:held.expiresAt,synthetic:true};
          cartOrders.set(entry.id,order);
          return ok({order,replayed:false},201);
        };
        const area=entry=>'/cart-reservations/'+entry.id;
        if(known){
          if(known.fingerprint!==fingerprint)return fail(409,'IDEMPOTENCY_CONFLICT');
          const prior=await known.operation;
          if(prior.status!==201&&prior.body.code!=='CART_RESULT_UNKNOWN')return prior;
          // If the reservation response was lost after committing, recover with a
          // read for the exact pre-allocated ID. Never execute a second reserve.
          const held=await call(inventory.url,area(known),'GET',traceId);
          if(prior.body.code==='CART_RESULT_UNKNOWN'){
            if(held.status!==200||!sameLines(held.body.lines,known.snapshot))return fail(502,'CART_RESULT_UNKNOWN');
            const recovered=register(known,held.body);
            known.operation=Promise.resolve(recovered);
            return ok({order:recovered.body.order,replayed:true});
          }
          if(held.status!==200)return held;
          return ok({order:{...prior.body.order,state:held.body.state},replayed:true});
        }
        const snapshot=lines.map(line=>{
          const product=products.get(line.sku);
          return {...line,currentRevision:product.revision,unitPriceCents:product.unitPriceCents};
        });
        const stale=snapshot.filter(line=>line.revision!==line.currentRevision);
        if(stale.length)return fail(409,'CART_PRODUCT_VERSION_CHANGED',{stale});
        const entry={id:randomUUID(),fingerprint,snapshot};
        entry.operation=(async()=>{
          try{
            const held=await call(inventory.url,'/cart-reservations','POST',traceId,{id:entry.id,lines:reservationLines(lines)});
            if(held.status===201)return register(entry,held.body);
            return held.status>=500?fail(502,'CART_RESULT_UNKNOWN'):held;
          }catch{return fail(502,'CART_RESULT_UNKNOWN');}
        })();
        cartKeys.set(body.idempotencyKey,entry);
        return entry.operation;
      }
      const cartId=cartPath.exec(path)?.[1];
      if(cartId&&['GET','DELETE'].includes(method)){
        const order=cartOrders.get(cartId);
        if(!order)return fail(404,'ORDER_NOT_FOUND');
        const held=await call(inventory.url,'/cart-reservations/'+cartId,method,traceId);
        return held.status===200?ok({order:{...order,state:held.body.state}}):held;
      }
      const id = orderPath.exec(path)?.[1];
      if (id && ['GET','DELETE'].includes(method)) {
        const order = orders.get(id);
        if (!order) return fail(404, 'ORDER_NOT_FOUND');
        const reservation = await call(inventory.url, '/reservations/' + id, method, traceId);
        return reservation.status === 200 ? ok({ order: { ...order, state: reservation.body.state } }) : reservation;
      }
      return fail(404, 'NOT_FOUND');
    })));
    const gateway = started(await listen(internal('gateway', (method, path, body, traceId) => {
      if(method==='POST'&&path==='/cart-orders'){
        if(!cartLines(body.lines)||typeof body.idempotencyKey!=='string'||!keyPattern.test(body.idempotencyKey)||
          Object.keys(body).some(key=>!['lines','idempotencyKey'].includes(key)))return fail(422,'INVALID_CART_ORDER');
        if(gatewayFault==='orders-unavailable')return fail(503,'GATEWAY_UNAVAILABLE');
        return call(catalog.url,path,method,traceId,body);
      }
      if (method === 'POST' && path === '/orders') {
        if (typeof body.sku !== 'string' || !skuPattern.test(body.sku) || !positive(body.quantity) ||
            typeof body.idempotencyKey !== 'string' || !keyPattern.test(body.idempotencyKey) ||
            (body.revision !== undefined && (!Number.isSafeInteger(body.revision) || body.revision < 1)) ||
            Object.keys(body).some(key => !['sku','quantity','idempotencyKey','revision'].includes(key))) return fail(422, 'INVALID_ORDER');
        if (gatewayFault === 'orders-unavailable') return fail(503, 'GATEWAY_UNAVAILABLE');
        return call(catalog.url, path, method, traceId, body);
      }
      if ((['GET','PATCH'].includes(method) && productPath.test(path)) ||
          (['GET','DELETE'].includes(method) && (orderPath.test(path)||cartPath.test(path)))) return call(catalog.url, path, method, traceId, body);
      return fail(404, 'NOT_FOUND');
    })));
    const storefront = started(await listen(async (request, response) => {
      const path = String(request.url);
      if (request.method === 'GET' && path === '/') return html(response);
      const prior = /^\/api\/traces\/([0-9a-f-]{36})$/.exec(path)?.[1];
      if (request.method === 'GET' && prior) return send(response, traces.has(prior)
        ? ok(traces.get(prior)) : fail(404, 'TRACE_NOT_FOUND'));
      if (!path.startsWith('/api/')) return send(response, fail(404, 'NOT_FOUND'));
      const traceId = startTrace();
      let result;
      try {
        const method = request.method;
        if (method === 'PATCH' && !authMatch(request.headers.authorization, adminToken)) result = fail(403, 'ADMIN_REQUIRED');
        else {
          const body = ['POST','PATCH'].includes(method) ? await readJson(request) : undefined;
          result = await call(gateway.url, path.slice(4), method, traceId, body);
        }
      } catch (error) {
        result = fail(error.status ?? (error instanceof SyntaxError ? 400 : 502),
          error.status ? error.message : error instanceof SyntaxError ? 'INVALID_JSON' : 'DEPENDENCY_FAILED');
      }
      addTrace(traceId, 'storefront', request.method, path, result.status, result.body.code);
      return send(response, result, traceId);
    }));
    let closing;
    return { url: storefront.url, adminToken, close: () => closing ??= Promise.all(services.map(s => s.close())),
      snapshot: () => { expire(); return structuredClone({ products: [...products.values()], reservations: [...holds.values()] }); } };
  } catch (error) {
    await Promise.all(services.map(s => s.close()));
    throw error;
  }
}
