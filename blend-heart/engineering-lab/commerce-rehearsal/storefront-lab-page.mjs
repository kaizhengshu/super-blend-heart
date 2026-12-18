const styles=`*{box-sizing:border-box}body{background:#f1f5f8;color:#182c3f;font:16px/1.55 system-ui,sans-serif;margin:0}main{max-width:900px;margin:32px auto;padding:0 18px}h1{font-size:clamp(1.65rem,5vw,2.3rem);margin:.25rem 0}small{color:#426277}a{color:#07585a}article{background:white;border:1px solid #d0dde5;border-radius:14px;padding:16px;margin:16px 0}h2{font-size:20px;margin:0 0 8px}label{display:inline-grid;margin:0 8px 8px 0;gap:3px;max-width:100%;font-size:.9rem}button,select,input{font:inherit;border:1px solid #798e9e;border-radius:7px;min-height:36px;padding:5px 8px;max-width:100%}button{background:#056469;color:white;cursor:pointer;margin:4px 4px 4px 0}button.secondary{background:#e7f1f2;color:#10434b}button:disabled{background:#d8e2e8;color:#3f5666;cursor:default}a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible{outline:3px solid #d06d18;outline-offset:2px}[role=status]{min-height:1.5em;overflow-wrap:anywhere}[hidden]{display:none!important}.summary{color:#143e52;font-weight:650}.subtle{color:#426277}`
export function labPage(res){
  res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"})
  res.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>商品与库存 · 进阶验收</title><style>${styles}</style><main>
<a href="/">返回商品详情</a><h1>商品与库存 · 进阶验收</h1>
<p>隔离测试，不收款、不发货。套装与普通商品共享组件；区域仓与模拟付款各用单独测试库存，不能混算。</p>
<article aria-labelledby="matrix-title"><h2 id="matrix-title">选择商品规格</h2>
<form id="matrix"><div id="choices"></div><button id="mx-quote" type="button">核对所选规格</button><button id="mx-buy" disabled>预占此规格</button><button id="mx-cancel" class="secondary" type="button" disabled>取消规格订单</button></form>
<p id="mx-data" class="summary"></p><p id="mx-status" role="status"></p><a hidden id="mx-trace">查看实际 Trace</a></article>
<article aria-labelledby="bundle-title"><h2 id="bundle-title">桌面套装</h2>
<form id="bundle"><label for="kits">套装数量</label><input id="kits" type="number" min="1" max="10" value="1" required>
<button id="kit-quote" type="button">核对套装与库存</button><button id="kit-buy" disabled>预占套装</button><button id="kit-cancel" class="secondary" type="button" disabled>取消套装订单</button></form>
<p id="kit-data" class="summary"></p><p id="kit-status" role="status"></p><a hidden id="kit-trace">查看实际 Trace</a></article>
<article aria-labelledby="region-title"><h2 id="region-title">区域配送与双仓承诺</h2>
<form id="region"><label>城市 <select id="city"><option value="north-city">北城</option><option value="split-city">双仓城</option><option value="south-city">南城</option><option value="remote-city">无覆盖地区</option></select></label>
<label>键盘 <input id="region-keyboard" type="number" min="0" max="10" value="1" required></label><label>杯子 <input id="region-mug" type="number" min="0" max="10" value="1" required></label>
<label><span><input id="split" type="checkbox"> 允许拆成多包</span></label><br>
<button id="region-quote" type="button">查看配送承诺</button><button id="region-buy" disabled>确认按此方案预占</button><button id="region-cancel" class="secondary" type="button" disabled>取消配送订单</button></form>
<p id="region-data" class="summary"></p><p id="region-status" role="status"></p><a hidden id="region-trace">查看实际 Trace</a></article>
<article aria-labelledby="life-title"><h2 id="life-title">模拟付款前的订单</h2>
<form id="life"><label>测试数量 <input id="life-qty" type="number" min="1" max="10" value="1" required></label>
<button id="life-place">创建待付款单</button><button id="life-read" type="button" class="secondary" disabled>核对订单状态</button>
<button id="life-cancel" type="button" class="secondary" disabled>取消待付款单</button></form>
<p class="subtle">这里只创建待付款单。模拟到账事件由测试操作员走专用入口，不是真实付款。</p>
<p id="life-status" role="status"></p><p id="life-ref" class="subtle"></p><a hidden id="life-trace">查看实际 Trace</a></article></main>
<script>
const el=id=>document.getElementById(id), iid=()=>crypto.randomUUID();
const states={mx:{},kit:{},region:{},life:{}};
const errors={VARIANT_NOT_FOUND:'不存在这个规格组合。',SKU_UNPUBLISHED:'此规格在当前渠道未上架。',CART_OUT_OF_STOCK:'库存不足，整单未占用库存。',
CART_PRODUCT_VERSION_CHANGED:'商品或套装已更新，请重新核对。',REGION_UNCOVERED:'该地区暂不可送。',REGION_OUT_OF_STOCK:'该地区库存不足。',
WAREHOUSE_SPLIT_REQUIRED:'无法单仓完成，允许拆包后再核对。',WAREHOUSE_PLAN_CHANGED:'承诺已变化，未占库；请重新核对。',IDEMPOTENCY_CONFLICT:'同一凭据内容有变，请不要重复提交。'};
const words={reserved:'已预占',released:'已释放',expired:'已过期','awaiting-payment':'待付款',paid:'已模拟到账',cancelled:'已取消','compensation-pending':'补偿待处理'};
const money=c=>'¥'+(c/100).toFixed(2);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const selectSpec=()=>Object.fromEntries([...el('choices').querySelectorAll('select')].map(x=>[x.name,x.value]));
const regionRequest=()=>({city:el('city').value,allowSplit:el('split').checked,
 items:['keyboard','mug'].map(type=>({sku:'regional-'+type,quantity:Number(el('region-'+type).value)})).filter(x=>x.quantity>0)});
const skuNames={keyboard:'机械键盘',mug:'陶瓷杯','regional-keyboard':'键盘','regional-mug':'陶瓷杯'};
const cityNames={'north-city':'北城','split-city':'双仓城','south-city':'南城','remote-city':'无覆盖地区'};
const siteNames={north:'北仓',central:'中仓',south:'南仓'};
const say=(k,s)=>el(k+'-status').textContent=s;
function show(k,text){el(k+'-data').textContent=text;}
async function http(k,path,method='GET',body){
 const reply=await fetch('/api'+path,{method,...(body&&{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),signal:AbortSignal.timeout(8000)});
 const data=await reply.json(),trace=reply.headers.get('x-trace-id');
 if(trace){const link=el(k+'-trace');link.href='/api/traces/'+trace;link.hidden=false;}
 return {ok:reply.ok,data,status:reply.status};
}
function action(k,handler){return async ev=>{
 ev?.preventDefault();const s=states[k];if(s.busy)return;
 s.busy=true;try{await handler(s);}catch{say(k,s.pending?'结果暂未确认，按原凭据再点一次。':'服务暂不可用，请重试。');}
 finally{s.busy=false;}
};}
function bind(k,id,handler,event='click'){el(id).addEventListener(event,action(k,handler));}
function known(k,result){
 if(result.ok)return true;
 say(k,errors[result.data.code]||result.data.code||'本次请求未完成。');
 return false;
}
function takeAccount(k,order){states[k].order=order;el(k+'-cancel').disabled=(order.state!=='reserved');}
async function buy(k,s){
 if(!s.quote||s.order?.state==='reserved')return;
 if(!s.pending&&((k==='mx'&&!same(s.view,selectSpec()))||(k==='kit'&&s.view!==Number(el('kits').value)))){
   s.quote=null;el(k+'-buy').disabled=true;say(k,'选择已变化，请重新核对。');return;
 }
 s.pending??={idempotencyKey:iid(),lines:[{sku:s.quote.sku,revision:s.quote.revision,quantity:s.quote.quantity}]};
 const r=await http(k,'/cart-orders','POST',s.pending);
 if(r.status<500)s.pending=null;
 if(!known(k,r)){if(r.status<500){s.quote=null;el(k+'-buy').disabled=true;}return;}
 takeAccount(k,r.data.order);el(k+'-buy').disabled=true;say(k,'已预占，合计 '+money(r.data.order.totalCents)+'。');
}
async function cancel(k,s){
 if(!s.order)return;
 const r=await http(k,'/cart-orders/'+s.order.id,'DELETE');
 if(known(k,r)){takeAccount(k,r.data.order);say(k,words[r.data.order.state]||r.data.order.state);}
}
bind('mx','mx-quote',async s=>{
 if(s.pending||s.order?.state==='reserved')return;
 const selection=selectSpec();
 s.quote=null;el('mx-buy').disabled=true;show('mx','');
 const r=await http('mx','/lab/catalog/resolve','POST',{selection});
 if(!same(selection,selectSpec())){say('mx','规格已切换，请核对当前选择。');return;}
 if(known('mx',r)){const v=r.data.variant;s.view=selection;s.quote={...v,quantity:1};el('mx-buy').disabled=!v.canBuy;
 show('mx',v.sku+' · '+money(v.unitPriceCents)+' · 可售 '+v.available);say('mx',v.canBuy?'可预占。':'无货。');}
});
bind('mx','matrix',s=>buy('mx',s),'submit');
bind('mx','mx-cancel',s=>cancel('mx',s));
bind('kit','kit-quote',async s=>{
 if(s.pending||s.order?.state==='reserved')return;
 const quantity=Number(el('kits').value);s.quote=null;el('kit-buy').disabled=true;
 const r=await http('kit','/lab/bundle');
 if(quantity!==Number(el('kits').value)){say('kit','数量已变化，请重新核对。');return;}
 if(known('kit',r)){
 const b=r.data.bundle;s.view=quantity;s.quote={...b,quantity};
 el('kit-buy').disabled=!el('kits').validity.valid||r.data.available<quantity;
 show('kit',money(b.unitPriceCents)+' / 套 · 可售 '+r.data.available+' 套 · '+b.components.map(c=>(skuNames[c.sku]||c.sku)+' × '+c.quantity).join('；'));
 say('kit','套装可售由组件库存共同决定。');}
});
bind('kit','bundle',s=>buy('kit',s),'submit');
bind('kit','kit-cancel',s=>cancel('kit',s));
el('kits').addEventListener('input',()=>{if(!states.kit.pending){states.kit.quote=null;el('kit-buy').disabled=true;}});
bind('region','region-quote',async s=>{
 if(s.pending||s.order?.state==='reserved')return;
 const wanted=regionRequest();
 s.quote=null;el('region-buy').disabled=true;show('region','');
 const r=await http('region','/lab/delivery/quote','POST',wanted);
 if(!same(wanted,regionRequest())){say('region','配送条件已变化，请重新核对。');return;}
 if(known('region',r)){s.view=wanted;s.quote=r.data.plan;el('region-buy').disabled=false;
 show('region',cityNames[s.quote.city]+'：'+s.quote.packages.map(x=>(siteNames[x.warehouseId]||x.warehouseId)+' '+x.items.map(y=>(skuNames[y.sku]||y.sku)+'×'+y.quantity).join('、')+' · '+x.etaDays+' 天').join('；')+'。整单 '+s.quote.etaDays+' 天。');
 say('region','请核对仓库和时间。');}
});
for(const id of ['city','region-keyboard','region-mug','split'])el(id).addEventListener('change',()=>{if(!states.region.pending){states.region.quote=null;el('region-buy').disabled=true;}});
bind('region','region',async s=>{
 if(!s.quote||s.order?.state==='reserved')return;
 if(!s.pending&&!same(s.view,regionRequest())){s.quote=null;el('region-buy').disabled=true;say('region','配送条件已变化，请重新核对。');return;}
 s.pending??={id:iid(),plan:s.quote};const r=await http('region','/lab/delivery/orders','POST',s.pending);
 if(r.status<500)s.pending=null;
 if(!known('region',r)){if(r.status<500){s.quote=null;el('region-buy').disabled=true;}return;}
 s.order=r.data.reservation;el('region-cancel').disabled=false;el('region-buy').disabled=true;say('region','已按原承诺预占。');
},'submit');
bind('region','region-cancel',async s=>{
 if(!s.order)return;
 const r=await http('region','/lab/delivery/orders/'+s.order.id,'DELETE');
 if(known('region',r)){el('region-cancel').disabled=true;s.order=r.data.reservation||{...s.order,state:'released'};say('region','已按原仓释放库存。');}
});
const reflectLife=(s,order)=>{s.order=order;el('life-read').disabled=false;el('life-cancel').disabled=order.status!=='awaiting-payment';
 el('life-place').disabled=order.status==='awaiting-payment';el('life-ref').textContent='测试订单号：'+order.id;say('life',words[order.status]||order.status);};
bind('life','life',async s=>{
 s.pending??={id:iid(),type:'place',orderId:iid(),quantity:Number(el('life-qty').value)};
 const r=await http('life','/lab/settlement','POST',s.pending);
 if(r.status<500)s.pending=null;
 if(known('life',r))reflectLife(s,r.data.order);
},'submit');
bind('life','life-read',async s=>{const r=await http('life','/lab/settlement/orders/'+s.order.id);if(known('life',r))reflectLife(s,r.data.order);});
bind('life','life-cancel',async s=>{const r=await http('life','/lab/settlement','POST',{id:iid(),type:'cancel',orderId:s.order.id});if(known('life',r))reflectLife(s,r.data.order);});
(async()=>{
 const r=await http('mx','/lab/catalog');
 if(!known('mx',r))return;
 const p=r.data.product;
 for(const key of p.optionIds){
  const label=document.createElement('label');label.textContent={color:'颜色',switches:'轴体',layout:'布局'}[key]||key;
  const select=document.createElement('select');select.name=key;
  for(const value of [...new Set(p.variants.map(v=>v.options[key]))]){const option=document.createElement('option');option.value=value;option.textContent=({color:'配色 ',switches:'轴体 ',layout:'布局 '}[key]||'')+value.split('-').at(-1);select.append(option);}
  select.addEventListener('change',()=>{if(!states.mx.pending){states.mx.quote=null;el('mx-buy').disabled=true;}});
  label.append(select);el('choices').append(label);
 }
})().catch(()=>say('mx','商品基础暂不可用。'));
</script></html>`)
}
