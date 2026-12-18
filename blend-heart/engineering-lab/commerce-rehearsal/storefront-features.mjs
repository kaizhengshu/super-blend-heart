import {createStockSettlement} from './stock-settlement.mjs'
import {createWarehousePromise} from './warehouse-promise.mjs'
import {createCatalogMatrix,createDemoVariantProduct} from './catalog-matrix.mjs'
import {createBundlePlanner} from './bundle-plan.mjs'

const SKU=/^[a-z][a-z0-9-]{0,79}$/
const ID=/^[a-zA-Z0-9_-]{8,80}$/
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x)
const hasFields=(x,allowed)=>plain(x)&&Object.keys(x).every(k=>allowed.includes(k))
const ok=(body,status=200)=>({status,body})
const bad=(status,code)=>({status,body:{code}})
const adapt=row=>ok(row,row.ok?200:(row.status||409))
const variantRoute=/^\/lab\/sku\/([a-z][a-z0-9-]{0,79})$/
const variantId=/^\/lab\/variant-stock\/([a-z][a-z0-9-]{0,79})$/
const regionOrder=/^\/lab\/delivery\/orders\/([a-zA-Z0-9_-]{8,80})$/
const settlementOrder=/^\/lab\/settlement\/orders\/([a-zA-Z0-9_-]{8,80})$/
const listFixture=[{sku:'desk-kit',components:[{sku:'keyboard',quantity:1},{sku:'mug',quantity:2}]}]
export function featureRoute(method,path){
  return (method==='GET'&&(path==='/lab/catalog'||
    path==='/lab/bundle'||
    path==='/lab/settlement/stock'||
    settlementOrder.test(path)||regionOrder.test(path)||variantRoute.test(path)))||
    (method==='POST'&&['/lab/catalog/resolve','/lab/settlement','/lab/delivery/quote','/lab/delivery/orders'].includes(path))||
    (method==='PATCH'&&(variantRoute.test(path)||path==='/lab/bundle'))||
    (method==='DELETE'&&regionOrder.test(path))
}
export const featureOperator=(method,path,body)=>method==='PATCH'||
  (method==='POST'&&path==='/lab/settlement'&&['payment','rule'].includes(body?.type))

export function createStorefrontFeatures({clock,readExtension,writeExtension}){
  const variantFixture=createDemoVariantProduct()
  const variantIds=new Set(variantFixture.variants.map(v=>v.sku))
  const capacity=sku=>variantIds.has(sku)?(variantFixture.variants.at(-1).sku===sku?3:2):0
  let matrixCache, matrixRef
  const getMatrix=()=>{
    const updates=readExtension('matrixChanges',[])
    const version=JSON.stringify(updates)
    if(matrixCache&&matrixRef===version)return matrixCache
    const fresh=createCatalogMatrix({products:[variantFixture]})
    for(const entry of updates){
      const result=fresh.updateVariant(entry.sku,entry.patch,{expectedRevision:entry.expectedRevision})
      if(!result.ok)throw Error('invalid stored catalog revision')
    }
    matrixRef=version;matrixCache=fresh
    return matrixCache
  }
  const getBundle=()=>createBundlePlanner({componentSkus:['keyboard','mug',...variantIds],bundles:listFixture,
    snapshot:readExtension('bundleSnapshot',undefined)})

  function productFor(sku){
    if(sku==='desk-kit'){
      const b=getBundle().get(sku)
      return {...b,sku,name:'桌面套装',unitPriceCents:15900,revision:b.version}
    }
    if(variantIds.has(sku)){
      const item=getMatrix().getSku(sku)
      return item.ok?item.variant:null
    }
  }
  function inventory(method,path,body,ctx){
    const vm=variantId.exec(path)
    if(method==='GET'&&vm&&variantIds.has(vm[1]))return ok({sku:vm[1],available:ctx.stock(vm[1])})
    if(path.startsWith('/lab/settlement')){
      const saved=readExtension('settlement',null)
      const domain=createStockSettlement(saved?{snapshot:saved}:{products:{'lifecycle-keyboard':1},
        rule:{version:'reserve-v1',mode:'reserve-on-order',ttlMs:120000}})
      if(method==='GET'&&path==='/lab/settlement/stock')return ok({stock:domain.stock('lifecycle-keyboard')})
      const orderId=settlementOrder.exec(path)?.[1]
      if(method==='GET'&&orderId){
        const order=domain.order(orderId)
        return order?ok({order}):bad(404,'LIFECYCLE_ORDER_NOT_FOUND')
      }
      if(method==='POST'&&path==='/lab/settlement'){
        if(!plain(body)||!ID.test(body.id??'')||typeof body.type!=='string')return bad(422,'INVALID_LIFECYCLE_EVENT')
        const fields={place:['orderId','quantity'],payment:['orderId','paymentId'],cancel:['orderId'],expire:['orderId'],rule:['rule']}[body.type]
        if(!fields||!hasFields(body,['id','type',...fields]))return bad(422,'INVALID_LIFECYCLE_EVENT')
        const event={...body,at:Math.floor(clock()),...(body.type==='place'&&{sku:'lifecycle-keyboard'})}
        const result=domain.apply(event)
        writeExtension('settlement',domain.snapshot())
        return adapt(result)
      }
    }
    if(path.startsWith('/lab/delivery/')){
      const saved=readExtension('warehouse',null)
      const domain=createWarehousePromise(saved?{snapshot:saved}:{})
      if(method==='POST'&&path==='/lab/delivery/quote'){
        if(!hasFields(body,['city','items','allowSplit']))return bad(422,'INVALID_WAREHOUSE_QUOTE')
        return adapt(domain.quote(body))
      }
      if(method==='POST'&&path==='/lab/delivery/orders'){
        if(!hasFields(body,['id','plan'])||!ID.test(body.id??'')||!plain(body.plan))return bad(422,'INVALID_WAREHOUSE_ORDER')
        const result=domain.reserve(body.plan,{id:body.id})
        if(result.ok)writeExtension('warehouse',domain.snapshot())
        return adapt(result)
      }
      const orderId=regionOrder.exec(path)?.[1]
      if(orderId&&method==='GET'){
        const reservation=domain.reservation(orderId)
        return reservation?ok({reservation}):bad(404,'WAREHOUSE_ORDER_NOT_FOUND')
      }
      if(orderId&&method==='DELETE'){
        const result=domain.release(orderId)
        if(result.ok)writeExtension('warehouse',domain.snapshot())
        return adapt(result)
      }
    }
  }
  async function catalog(method,path,body,ctx){
    const matrix=getMatrix()
    if(method==='GET'&&path==='/lab/catalog')return adapt(matrix.getProduct(variantFixture.productId))
    if((method==='POST'&&path==='/lab/catalog/resolve')||method==='GET'&&variantRoute.test(path)){
      if(method==='POST'&&!hasFields(body,['selection','channel']))return bad(422,'INVALID_VARIANT_SELECTION')
      const result=method==='POST'?matrix.resolveVariant(variantFixture.productId,body.selection,{channel:body.channel||'web'}):matrix.getSku(variantRoute.exec(path)[1])
      if(!result.ok)return adapt(result)
      const stock=await ctx.forward('/lab/variant-stock/'+result.variant.sku,'GET')
      if(stock.status!==200)return stock
      return ok({variant:{...result.variant,available:stock.body.available,canBuy:stock.body.available>0}})
    }
    if(method==='PATCH'&&variantRoute.test(path)){
      if(!hasFields(body,['expectedRevision','unitPriceCents','channels']))return bad(422,'INVALID_VARIANT_UPDATE')
      const sku=variantRoute.exec(path)[1], {expectedRevision,...patch}=body
      matrixCache=null;matrixRef=undefined
      const result=matrix.updateVariant(sku,patch,{expectedRevision})
      if(result.ok)writeExtension('matrixChanges',[...readExtension('matrixChanges',[]),{sku,patch,expectedRevision}])
      return adapt(result)
    }
    if(method==='GET'&&path==='/lab/bundle'){
      const stock=(await Promise.all(['keyboard','mug'].map(sku=>ctx.forward('/products/'+sku,'GET'))))
      if(stock.some(r=>r.status!==200))return stock.find(r=>r.status!==200)
      const current=Object.fromEntries(stock.map(o=>[o.body.sku,o.body.available]))
      return ok({bundle:productFor('desk-kit'),available:getBundle().available('desk-kit',sku=>current[sku])})
    }
    if(method==='PATCH'&&path==='/lab/bundle'){
      if(!hasFields(body,['expectedVersion','components'])||!Array.isArray(body.components)||!body.components.every(c=>['keyboard','mug'].includes(c?.sku)))return bad(422,'INVALID_BUNDLE_UPDATE')
      try{
        const bundle=getBundle()
        const updated=bundle.replace('desk-kit',body)
        writeExtension('bundleSnapshot',bundle.snapshot())
        return ok({bundle:updated})
      }catch(e){return bad(409,e.code||'BUNDLE_CHANGE_REJECTED')}
    }
    if(path.startsWith('/lab/settlement')||path.startsWith('/lab/delivery/'))return ctx.forward(path,method,body)
  }
  return {inventory,catalog,variantIds,capacity,productFor,bundle:{plan:lines=>getBundle().plan(lines)}}
}
