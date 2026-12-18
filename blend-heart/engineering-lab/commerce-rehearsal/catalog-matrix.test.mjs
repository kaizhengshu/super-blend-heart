import test from 'node:test';
import assert from 'node:assert/strict';
import { createCatalogMatrix, createDemoVariantProduct, catalogAvailability } from './catalog-matrix.mjs';

const demo=()=>createCatalogMatrix({products:[createDemoVariantProduct()]});
const product='keyboard-matrix', first='keyboard-1-1-1', last='keyboard-10-5-5';
const choice={color:'color-10',switches:'switch-5',layout:'layout-5'};

test('all 250 distinct variants remain reachable with stable SKU, price and revision',()=>{
  const catalog=demo();
  const report=catalog.getProduct(product).product;
  assert.deepEqual(report.optionIds,['color','switches','layout']);
  assert.equal(report.variants.length,250);
  assert.equal(new Set(report.variants.map(item=>item.sku)).size,250);
  const expected={sku:last,productId:product,options:choice,unitPriceCents:11055,revision:1,channels:['web']};
  assert.deepEqual(report.variants.at(-1),expected);
  assert.deepEqual(catalog.resolveVariant(product,choice),{ok:true,variant:expected});
  assert.deepEqual(catalog.resolveVariant(product,{layout:choice.layout,switches:choice.switches,color:choice.color}),{ok:true,variant:expected});
  for(const variant of report.variants)
    assert.deepEqual(catalog.resolveVariant(product,variant.options).variant,variant);
});

test('missing combinations, unpublished variants, and insufficient inventory have different outcomes',()=>{
  const catalog=demo();
  assert.equal(catalog.resolveVariant(product,{...choice,layout:'layout-6'}).code,'VARIANT_NOT_FOUND');
  assert.equal(catalog.resolveVariant(product,{color:choice.color,layout:choice.layout}).code,'INVALID_VARIANT_SELECTION');
  assert.equal(catalog.resolveVariant(product,{...choice,quantity:'none'}).code,'INVALID_VARIANT_SELECTION');
  assert.equal(catalog.getProduct('unknown').code,'PRODUCT_NOT_FOUND');
  assert.equal(catalog.resolveVariant(product,choice,{channel:'mobile'}).code,'SKU_UNPUBLISHED');
  const variant=catalog.resolveVariant(product,choice).variant;
  assert.deepEqual(catalogAvailability(variant,0),{ok:false,status:409,code:'OUT_OF_STOCK',sku:last,available:0});
  assert.equal(catalogAvailability(variant,2,3).code,'OUT_OF_STOCK');
  assert.equal(catalogAvailability(variant,null).code,'INVENTORY_UNAVAILABLE');
  assert.equal(catalogAvailability(variant,2,2).ok,true);
  assert.equal(catalog.getSku(first).variant.sku,first);
});

test('channel and price CAS preserves identity and cannot leak unpublished data',()=>{
  const catalog=demo();
  const updated=catalog.updateVariant(last,{channels:['mobile'],unitPriceCents:8999},{expectedRevision:1});
  assert.equal(updated.variant.revision,2);
  assert.deepEqual(updated.variant.options,choice);
  const notPublic=catalog.resolveVariant(product,choice);
  assert.deepEqual(notPublic,{ok:false,status:409,code:'SKU_UNPUBLISHED',sku:last,channel:'web'});
  assert.equal(catalog.getProduct(product).product.variants.length,249);
  assert.equal(catalog.getProduct(product,{channel:'mobile'}).product.variants.length,1);
  assert.equal(catalog.getSku(last,{channel:'mobile'}).variant.unitPriceCents,8999);
  assert.equal(catalog.updateVariant(last,{unitPriceCents:7999},{expectedRevision:1}).code,'PRODUCT_VERSION_CHANGED');
  assert.equal(catalog.updateVariant(last,{options:choice},{expectedRevision:2}).code,'INVALID_VARIANT_UPDATE');
  assert.equal(catalog.updateVariant(last,{channels:['mobile'],unitPriceCents:8999},{expectedRevision:2}).variant.revision,2);
  assert.equal(catalog.updateVariant(last,{channels:[]},{expectedRevision:2}).variant.revision,3);
  assert.equal(catalog.getSku(last,{channel:'mobile'}).code,'SKU_UNPUBLISHED');
  assert.equal(catalog.getSku(first).variant.revision,1);
});

test('duplicate SKUs and duplicate option tuples fail initialization; callers cannot change stored data',()=>{
  const duplicateTuple=createDemoVariantProduct();
  duplicateTuple.variants[1].options=duplicateTuple.variants[0].options;
  assert.throws(()=>createCatalogMatrix({products:[duplicateTuple]}),/duplicate variant combination/);
  const duplicateSku=createDemoVariantProduct();
  duplicateSku.variants[1].sku=duplicateSku.variants[0].sku;
  assert.throws(()=>createCatalogMatrix({products:[duplicateSku]}),/duplicate SKU identity/);
  const unsafe=createDemoVariantProduct();
  unsafe.optionIds[0]='constructor';
  assert.throws(()=>createCatalogMatrix({products:[unsafe]}),/invalid optionIds/);
  const input=createDemoVariantProduct(), catalog=createCatalogMatrix({products:[input]});
  input.variants[0].options.color='color-10';
  input.variants[0].channels.push('mobile');
  const output=catalog.getSku(first).variant;
  output.options.color='color-10';
  output.channels.length=0;
  assert.equal(catalog.getSku(first).variant.options.color,'color-1');
  assert.equal(catalog.getSku(first,{channel:'mobile'}).code,'SKU_UNPUBLISHED');
});
