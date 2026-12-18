import {createHash} from 'node:crypto'

const copy = value => structuredClone(value)
const compare = (a,b) => a === b ? 0 : a < b ? -1 : 1
const key = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/.test(value) &&
  !Object.hasOwn(Object.prototype,value)
const orderId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value)
const integer = (value,min,max=Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value)&&value>=min&&value<=max
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const fail = (code,extra={}) => ({ok:false,code,...extra})

export const regionalSkus = Object.freeze({keyboard:'regional-keyboard',mug:'regional-mug'})
export const regionalCities = Object.freeze([
  {id:'north-city',name:'北城（支持单仓）'},
  {id:'split-city',name:'双仓城（可拆包）'},
  {id:'south-city',name:'南城（部分商品可达）'},
  {id:'remote-city',name:'远城（无配送覆盖）'},
].map(Object.freeze))

function fixtures({keyboard,mug}){
  return {
    warehouses:{
      north:{[keyboard]:2,[mug]:0},south:{[keyboard]:0,[mug]:2},central:{[keyboard]:1,[mug]:2},
    },
    cities:{
      'north-city':{north:1,south:3,central:2},'split-city':{north:1,south:3},
      'south-city':{south:2},'remote-city':{},
    },
  }
}

function normalized(items){
  if(!Array.isArray(items)||items.length<1||items.length>20)return null
  const lines=new Map()
  for(const row of items){
    if(!row||!key(row.sku)||!integer(row.quantity,1,20))return null
    const quantity=(lines.get(row.sku)||0)+row.quantity
    if(quantity>20)return null
    lines.set(row.sku,quantity)
  }
  return [...lines].sort(([a],[b])=>compare(a,b)).map(([sku,quantity])=>({sku,quantity}))
}

function canonical(plan){
  return {schema:1,city:plan.city,items:plan.items,allowSplit:plan.allowSplit,packages:plan.packages,etaDays:plan.etaDays}
}

export function createWarehousePromise(options={}){
  const {snapshot,skus=regionalSkus}=options
  const defaults=fixtures(skus)
  const capacity=copy(options.warehouses??defaults.warehouses)
  const routes=copy(options.cities??defaults.cities)
  const skuSet=new Set()
  for(const [id,units] of Object.entries(capacity)){
    if(!key(id)||!units||typeof units!=='object'||Array.isArray(units))throw Error('无效的仓库配置')
    for(const [sku,quantity] of Object.entries(units)){
      if(!key(sku)||!integer(quantity,0,1_000_000))throw Error('无效的仓库库存配置')
      skuSet.add(sku)
    }
  }
  for(const [city,providers] of Object.entries(routes)){
    if(!key(city)||!providers||typeof providers!=='object'||Array.isArray(providers)||
      Object.entries(providers).some(([id,eta])=>!Object.hasOwn(capacity,id)||!integer(eta,1,365)))
      throw Error('无效的城市配送覆盖配置')
  }
  const topology=hash([
    Object.entries(capacity).sort(([a],[b])=>compare(a,b)).map(([id,lines])=>[id,Object.entries(lines).sort(([a],[b])=>compare(a,b))]),
    Object.entries(routes).sort(([a],[b])=>compare(a,b)).map(([id,warehouses])=>[id,Object.entries(warehouses).sort(([a],[b])=>compare(a,b))]),
  ])
  if(snapshot&&(snapshot.schema!==1||snapshot.topology!==topology||!Array.isArray(snapshot.reservations)||
    !integer(snapshot.sequence,0)))throw Error('区域库存快照与仓库配置不匹配')
  const inventory=copy(capacity)
  let sequence=snapshot?.sequence??0
  const reservations=new Map()

  const available=(id,sku)=>inventory[id][sku]??0
  function apply(packages, direction){
    for(const pack of packages)for(const {sku,quantity} of pack.items)
      inventory[pack.warehouseId][sku]=available(pack.warehouseId,sku)+direction*quantity
  }
  for(const record of snapshot?.reservations??[]){
    if(!orderId(record?.id)||reservations.has(record.id)||!['reserved','released'].includes(record.state)||
      !record.plan||!Array.isArray(record.plan.packages)||record.plan.label!==hash(canonical(record.plan)))
      throw Error('区域库存快照中的预占记录无效')
    for(const pack of record.plan.packages){
      if(!Object.hasOwn(inventory,pack.warehouseId)||!normalized(pack.items)||
        pack.items.some(row=>!Object.hasOwn(inventory[pack.warehouseId],row.sku)))throw Error('区域库存快照中的包裹无效')
    }
    if(record.state==='reserved')apply(record.plan.packages,-1)
    reservations.set(record.id,copy(record))
  }
  if(Object.values(inventory).some(units=>Object.values(units).some(n=>n<0)))throw Error('区域库存快照超出初始库存')

  function quote({city,items,allowSplit=false}={}){
    const lines=normalized(items)
    if(!lines||typeof allowSplit!=='boolean'||lines.some(line=>!skuSet.has(line.sku)))return fail('INVALID_WAREHOUSE_REQUEST')
    if(!key(city)||!Object.hasOwn(routes,city)||!Object.keys(routes[city]).length)return fail('REGION_UNCOVERED',{city})
    const route=routes[city]
    const eligible=Object.keys(route).sort((a,b)=>route[a]-route[b]||compare(a,b))
    const pack=(warehouseId,items)=>({warehouseId,etaDays:route[warehouseId],items})
    const publish=packages=>{
      const base=canonical({city,items:lines,allowSplit,packages,etaDays:Math.max(...packages.map(p=>p.etaDays))})
      return {ok:true,plan:{...base,label:hash(base)}}
    }
    const single=eligible.find(id=>lines.every(row=>available(id,row.sku)>=row.quantity))
    if(single)return publish([pack(single,lines)])
    // Enumerate feasible pairs. Choose lowest maximum ETA, then deterministic warehouse order.
    const pairs=[]
    for(let a=0;a<eligible.length;a++)for(let b=a+1;b<eligible.length;b++){
      const first=eligible[a], second=eligible[b]
      if(lines.every(row=>available(first,row.sku)+available(second,row.sku)>=row.quantity))pairs.push([first,second,a,b])
    }
    pairs.sort((x,y)=>route[x[1]]-route[y[1]]||x[2]-y[2]||x[3]-y[3])
    if(!pairs.length)return fail('REGION_OUT_OF_STOCK',{city})
    if(!allowSplit)return fail('WAREHOUSE_SPLIT_REQUIRED',{city})
    const [first,second]=pairs[0]
    const left=[],right=[]
    for(const row of lines){
      const quantity=Math.min(row.quantity,available(first,row.sku))
      if(quantity)left.push({sku:row.sku,quantity})
      if(row.quantity>quantity)right.push({sku:row.sku,quantity:row.quantity-quantity})
    }
    return publish([pack(first,left),pack(second,right)])
  }

  function reserve(plan,{id}={}){
    if(id!==undefined&&!orderId(id))return fail('INVALID_WAREHOUSE_REQUEST')
    if(!plan||typeof plan.label!=='string')return fail('INVALID_WAREHOUSE_REQUEST')
    const previous=reservations.get(id)
    if(previous)return previous.plan.label===plan.label&&hash(canonical(plan))===plan.label
      ? {ok:true,replayed:true,reservation:copy(previous)}
      : fail('WAREHOUSE_RESERVATION_CONFLICT')
    const next=quote(plan)
    if(!next.ok||next.plan.label!==plan.label||hash(canonical(plan))!==plan.label)
      return fail('WAREHOUSE_PLAN_CHANGED',{quote:next})
    if(id===undefined){
      do{id='warehouse-'+(++sequence)}while(reservations.has(id))
    }
    const record={id,state:'reserved',plan:next.plan}
    apply(record.plan.packages,-1)
    reservations.set(id,record)
    return {ok:true,reservation:copy(record)}
  }

  function release(id){
    const record=reservations.get(typeof id==='object'?id?.id:id)
    if(!record)return fail('WAREHOUSE_RESERVATION_NOT_FOUND')
    if(record.state==='released')return {ok:true,replayed:true,reservation:copy(record)}
    apply(record.plan.packages,1)
    record.state='released'
    return {ok:true,reservation:copy(record)}
  }

  return {
    quote,reserve,release,
    reservation:id=>copy(reservations.get(id)??null),
    stock:()=>copy(inventory),
    snapshot:()=>({schema:1,topology,sequence,reservations:copy([...reservations.values()])}),
  }
}
