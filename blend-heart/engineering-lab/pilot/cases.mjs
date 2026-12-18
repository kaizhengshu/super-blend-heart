// Public reference patterns, synthetic facts, no customer records or merchant connections.
export const coreSystems=Object.freeze(['storefront','gateway','catalog','inventory'])
export const cases=Object.freeze({
  'flash-stock':{title:'大促：并发下单防超卖',systems:coreSystems,prd:'大促前端收到多笔并发订单时，库存最多只确认可售数量。重复请求不可二次扣减，取消依规则归还；支付或履约未确认时不得宣称下单成功。以有限 SKU 和合成订单验证。',rule:'库存守恒、确认不超过可售量、重试和释放幂等。',source:'https://shopify.dev/docs/api/admin-graphql/latest/mutations/inventorySetQuantities'},
  'coupon-quote':{title:'营销：优惠叠加与金额分摊',systems:coreSystems,prd:'结算前校验商品、订单和运费券是否可同用，金额单位为分。报价、库存确认和履约信息一致；重试不得叠加优惠。必须说明不兼容组合如何返回。',rule:'应收与分摊守恒；未知、过期、不兼容规则明确。',source:'https://help.shopify.com/en/manual/discounts/discount-combinations'},
  'multi-warehouse':{title:'履约：跨仓订单分单和部分发货',systems:coreSystems,prd:'一笔订单分配多个仓库，按订单行记录拆包。部分发货不得显示整单已发货；同批次重试不能重复发货；仓库缺货有显式阻断。',rule:'实际拆包数量守恒，部分履约不提前关闭整单。',source:'https://shopify.dev/docs/api/admin-graphql/latest/mutations/fulfillmentOrderSplit'},
  'return-refund':{title:'售后：逆向质检、部分退款、库存回补',systems:coreSystems,prd:'同一订单允许按已交付订单行发起部分售后。未发取消和已发退货走不同证据链；合格质检才回库，重复回执不能重复退款；退款不能超过该行实付。',rule:'退款上限、质检门禁、回库和支付记账幂等。',source:'https://shopify.dev/docs/api/admin-graphql/latest/mutations/refundCreate'},
  'merchant-settlement':{title:'财务：商家结算、支付退款差异对账',systems:coreSystems,prd:'按订单、支付及退款事件生成日终对账草稿。使用唯一外部标识核对重复、迟到及差异，不凭推断补差；本试点无真实资金拨付。',rule:'订单实收、退款与净结算可相互核对；差异单独列出。',source:'https://docs.stripe.com/reports/payout-reconciliation'},
  'cross-border':{title:'跨境：贸易资料与多段履约',systems:coreSystems,prd:'只有具备可核对的商品及申报资料，才允许创建模拟跨境发运；承运和履约状态分开记录。缺少资料不得出库，重复回执不得重复发货。仅虚拟运单，不提交真实海关。',rule:'缺件不放行、正向承运状态可追溯、回执幂等。',source:'https://shopify.dev/docs/api/admin-graphql/latest/objects/DeliveryProfile'},
})
