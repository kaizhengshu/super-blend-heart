// Scenario metadata and ordinary synthetic business inputs, not workflow logic.
// These declarations deliberately contain no URLs, commands, or approval overrides.
const scenarios = {
  mall: {
    id:'mall',label:'商城',systemId:'mall',
    case:{id:'MALL-CAP-15',sku:'keyboard',quantity:2,expectedDiscountCents:1500},
    baselineCap:1000,candidateCap:1500,products:[['keyboard',12999],['mug',2599]],
    coupon:'SAVE10',minimumCents:5000,percentOff:10,
    requirement:'产品需求：商城 SAVE10 满 50 元按 10% 折扣，封顶从 10 元调整到 15 元。需要双接口及日志对照验证。',
    spec:'# 商城优惠券详细设计\n\n产品讨论结论：结算满 5,000 分后打九折，最多抵扣 1,500 分。使用服务端 SKU 单价，金额单位是分。本场景只验证当前有效券的折扣封顶；不覆盖真实支付或订单。\n\n两步验收：先查商品单价，再把实收 SKU 串到结算报价。要求响应金额正确，两次查询及结算结果必须可按同一 trace 和制品摘要核对。',
  },
  travel: {
    id:'travel',label:'航旅行李券',systemId:'travel',
    case:{id:'TRAVEL-BAG-CAP-40',sku:'bag-23kg',quantity:2,expectedDiscountCents:4000},
    baselineCap:2500,candidateCap:4000,products:[['bag-23kg',16900],['bag-32kg',25900]],
    coupon:'BAG15',minimumCents:30000,percentOff:15,
    requirement:'产品需求：合成航旅平台的预付托运行李券 BAG15，行李费满 300 元抵扣 15%，每笔封顶从 25 元调整到 40 元。以两份 23 公斤额度为复测样本，核对报价接口、SQL 与业务日志。不接入真实航空公司或支付。',
    spec:'# 航旅行李券详细设计\n\n范围：仅模拟预付行李报价，不接真实航班、航司、旅客、订单或付款。价格由服务端合成目录决定，金额均为分。\n\n规则：BAG15 在行李费满 30,000 分后按 15% 抵扣，向下取整，封顶 4,000 分；未达门槛不适用。23 公斤额度每份 16,900 分，32 公斤额度每份 25,900 分。\n\n验收：案例 TRAVEL-BAG-CAP-40 先查 bag-23kg 单价，再以响应 SKU 报价两份，合计 33,800 分。旧版抵扣 2,500 分（应付 31,300 分），新版应抵扣 4,000 分（应付 29,800 分）。两次调用及参数化 SQL、结算业务日志必须能按同一 trace 与制品摘要核对。',
  },
}

const positive = n=>Number.isSafeInteger(n)&&n>0
const invalid = label=>{throw new TypeError('无效的实验室场景：'+label)}

function assertScenario(s) {
  const {id,label,systemId,products,coupon,minimumCents,percentOff,baselineCap,candidateCap,requirement,spec}=s
  if(id!==systemId||!['mall','travel'].includes(id)||!label||!requirement||!spec||!/^\s*# /.test(spec)||
     !/^[A-Z0-9]{1,32}$/.test(coupon)||!positive(minimumCents)||!positive(percentOff)||percentOff>=100||
     !positive(baselineCap)||!positive(candidateCap)||candidateCap<=baselineCap)invalid(id)
  if(!Array.isArray(products)||products.length<2||products.some(row=>!Array.isArray(row)||row.length!==2||
     !/^[a-z0-9-]{1,40}$/.test(row[0])||!positive(row[1])||row[1]>10000000)||
     new Set(products.map(row=>row[0])).size!==products.length)invalid(id+' 商品目录')
  const sample=s.case
  const row=products.find(([sku])=>sku===sample.sku)
  if(!/^[A-Z0-9-]{1,40}$/.test(sample.id)||!row||!positive(sample.quantity)||sample.quantity>20||
     sample.expectedDiscountCents!==candidateCap)invalid(id+' 关键用例')
  const subtotal=row[1]*sample.quantity
  // Intentionally exercise both caps, not the floor, price minimum, or a
  // fortunate equivalent baseline. Otherwise the improvement is untestable.
  if(subtotal<minimumCents||Math.floor(subtotal*percentOff/100)<=candidateCap)
    invalid(id+' 样本必须覆盖封顶差异')
}

function deepFreeze(value){
  if(value&&typeof value==='object'){
    for(const child of Object.values(value))deepFreeze(child)
    Object.freeze(value)
  }
  return value
}
for(const value of Object.values(scenarios))assertScenario(value)
deepFreeze(scenarios)
export const scenarioIds=Object.freeze(Object.keys(scenarios))

export function getScenario(id='mall'){
  if(typeof id!=='string'||!Object.hasOwn(scenarios,id))invalid('仅支持 mall 或 travel')
  return scenarios[id]
}
