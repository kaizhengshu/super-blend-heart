// Product-layer contract. Catalog owns SKU identity, price and publication;
// the caller must probe inventory using the exact resolved SKU.
const ID=/^[a-z0-9][a-z0-9_-]{0,63}$/;
const id=value=>typeof value==='string'&&ID.test(value);
const money=value=>Number.isSafeInteger(value)&&value>=0;
const revision=value=>Number.isSafeInteger(value)&&value>=1;
const object=value=>value!==null&&typeof value==='object'&&
  (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const problem=(status,code,details={})=>({ok:false,status,code,...details});
const invariant=(condition,message)=>{if(!condition)throw new TypeError(message);};
const unique=values=>values.length===new Set(values).size;
const optionsKey=(optionIds,selection)=>JSON.stringify(optionIds.map(key=>selection[key]));
const selectionValid=(optionIds,selection)=>object(selection)&&
  Object.keys(selection).length===optionIds.length&&
  optionIds.every(key=>Object.hasOwn(selection,key)&&id(selection[key]));
const channelList=value=>Array.isArray(value)&&[...value].every(id)&&unique(value);
const validChannel=channel=>id(channel);
const defaultChannel='web';
const reservedKey=key=>['__proto__','constructor','prototype'].includes(key);
const cloneVariant=variant=>({...variant,options:{...variant.options},channels:[...variant.channels]});

export function createCatalogMatrix({products}={}) {
  invariant(Array.isArray(products),'products must be an array');
  const productMap=new Map(), skuMap=new Map();
  for(const record of products) {
    invariant(object(record)&&id(record.productId)&&typeof record.name==='string'&&record.name.trim(),
      'invalid product');
    invariant(!productMap.has(record.productId),'duplicate productId');
    const {productId,name,optionIds,variants}=record;
    invariant(Array.isArray(optionIds)&&optionIds.length>=1&&optionIds.length<=3&&
      [...optionIds].every(key=>id(key)&&!reservedKey(key))&&unique(optionIds),'invalid optionIds');
    invariant(Array.isArray(variants)&&variants.length>=1&&variants.length<=250,'invalid variant count: 1–250');
    const combinations=new Map(), skus=[];
    for(const variant of variants) {
      invariant(object(variant)&&id(variant.sku)&&selectionValid(optionIds,variant.options)&&
        money(variant.unitPriceCents),'invalid variant');
      const channels=variant.channels===undefined?[defaultChannel]:variant.channels;
      const version=variant.revision===undefined?1:variant.revision;
      invariant(channelList(channels)&&revision(version),'invalid variant channels or revision');
      const key=optionsKey(optionIds,variant.options);
      invariant(!combinations.has(key),'duplicate variant combination');
      invariant(!skuMap.has(variant.sku),'duplicate SKU identity');
      const normalized={sku:variant.sku,productId,options:{...variant.options},
        unitPriceCents:variant.unitPriceCents,revision:version,channels:[...channels]};
      skus.push(normalized.sku);
      combinations.set(key,normalized.sku);
      skuMap.set(normalized.sku,normalized);
    }
    productMap.set(productId,{productId,name,optionIds:[...optionIds],skus,combinations});
  }

  function getSku(sku,{channel=defaultChannel}={}) {
    if(!id(sku)||!validChannel(channel))return problem(422,'INVALID_VARIANT_SELECTION');
    const variant=skuMap.get(sku);
    if(!variant)return problem(404,'VARIANT_NOT_FOUND');
    if(!variant.channels.includes(channel))return problem(409,'SKU_UNPUBLISHED',{sku,channel});
    return {ok:true,variant:cloneVariant(variant)};
  }

  function getProduct(productId,{channel=defaultChannel}={}) {
    if(!id(productId)||!validChannel(channel))return problem(422,'INVALID_VARIANT_SELECTION');
    const record=productMap.get(productId);
    if(!record)return problem(404,'PRODUCT_NOT_FOUND');
    const variants=record.skus.map(sku=>getSku(sku,{channel})).filter(result=>result.ok).map(result=>result.variant);
    return {ok:true,product:{productId,name:record.name,optionIds:[...record.optionIds],variants}};
  }

  function resolveVariant(productId,selection,{channel=defaultChannel}={}) {
    if(!id(productId)||!validChannel(channel))return problem(422,'INVALID_VARIANT_SELECTION');
    const record=productMap.get(productId);
    if(!record)return problem(404,'PRODUCT_NOT_FOUND');
    if(!selectionValid(record.optionIds,selection))return problem(422,'INVALID_VARIANT_SELECTION');
    const sku=record.combinations.get(optionsKey(record.optionIds,selection));
    if(!sku)return problem(404,'VARIANT_NOT_FOUND',{productId});
    return getSku(sku,{channel});
  }

  // Invoke from a trusted admin route. The matrix does not authenticate callers.
  // SKU and option identity are intentionally not mutable through this method.
  function updateVariant(sku,patch,{expectedRevision}={}) {
    if(!id(sku)||!object(patch)||!revision(expectedRevision)||
      !Object.keys(patch).length||Object.keys(patch).some(key=>!['unitPriceCents','channels'].includes(key))||
      (Object.hasOwn(patch,'unitPriceCents')&&!money(patch.unitPriceCents))||
      (Object.hasOwn(patch,'channels')&&!channelList(patch.channels)))return problem(422,'INVALID_VARIANT_UPDATE');
    const previous=skuMap.get(sku);
    if(!previous)return problem(404,'VARIANT_NOT_FOUND');
    if(previous.revision!==expectedRevision)return problem(409,'PRODUCT_VERSION_CHANGED',{revision:previous.revision});
    const unitPriceCents=Object.hasOwn(patch,'unitPriceCents')?patch.unitPriceCents:previous.unitPriceCents;
    // Ordering channels is not a behavioral change and must not invalidate quotes.
    const channels=Object.hasOwn(patch,'channels')?[...patch.channels].sort():previous.channels;
    const changed=unitPriceCents!==previous.unitPriceCents||
      JSON.stringify([...channels].sort())!==JSON.stringify([...previous.channels].sort());
    if(!changed)return {ok:true,variant:cloneVariant(previous)};
    if(!revision(previous.revision+1))return problem(409,'PRODUCT_REVISION_LIMIT');
    const variant={...previous,unitPriceCents,channels,revision:previous.revision+1};
    skuMap.set(sku,variant);
    return {ok:true,variant:cloneVariant(variant)};
  }

  return Object.freeze({getProduct,getSku,resolveVariant,updateVariant});
}

// Null/missing/untrusted inventory is not a claim of zero stock.
export function catalogAvailability(variant,available,quantity=1) {
  if(!object(variant)||!id(variant.sku)||!Number.isSafeInteger(quantity)||quantity<1)
    return problem(422,'INVALID_VARIANT_SELECTION');
  if(!Number.isSafeInteger(available)||available<0)
    return problem(503,'INVENTORY_UNAVAILABLE',{sku:variant.sku});
  if(available<quantity)return problem(409,'OUT_OF_STOCK',{sku:variant.sku,available});
  return {ok:true,sku:variant.sku,available};
}

export function createDemoVariantProduct() {
  const variants=[];
  for(let color=1;color<=10;color++)for(let switches=1;switches<=5;switches++)for(let layout=1;layout<=5;layout++){
    const options={color:'color-'+color,switches:'switch-'+switches,layout:'layout-'+layout};
    variants.push({sku:'keyboard-'+color+'-'+switches+'-'+layout,options,
      unitPriceCents:10000+color*100+switches*10+layout,channels:[defaultChannel]});
  }
  return {productId:'keyboard-matrix',name:'矩阵键盘（合成商品）',optionIds:['color','switches','layout'],variants};
}
