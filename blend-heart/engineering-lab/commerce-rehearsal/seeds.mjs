export const seedVersion = 'bh-commerce-rehearsal-v1';

// All entities are synthetic. Expectations are stored outside the responders.
export const scenarios = [
  {
    id: 'flash-stock', title: '大促抢购库存', systems: ['inventory', 'warehouse'],
    seed: { sku: 'keyboard', onHand: 5, reserved: 2, requests: [2, 2] },
    expected: { accepted: 1, denied: 1, available: 1, pickQuantity: 2, warehouse: 'WH-DEMO-EAST' },
  },
  {
    id: 'coupon-quote', title: '优惠报价与订单确认', systems: ['mall', 'orders'],
    seed: { items: [{ sku: 'keyboard', quantity: 2 }], coupon: 'SAVE10', expiredCoupon: 'ENDED' },
    expected: { subtotal: 25998, discount: 1500, total: 24498, expired: 'COUPON_EXPIRED', orderTotal: 24498 },
  },
  {
    id: 'multi-warehouse', title: '订单分单与多仓履约', systems: ['orders', 'inventory', 'warehouse', 'fulfillment'],
    seed: { sku: 'mug', quantity: 5, stock: [{ id: 'WH-DEMO-EAST', available: 2 }, { id: 'WH-DEMO-WEST', available: 4 }] },
    expected: { allocated: 5, packages: 2, originCount: 2, deliveryCents: 1800, shortage: 'NO_ALLOCATION' },
  },
  {
    id: 'return-refund', title: '退货验收与逆向退款', systems: ['orders', 'warehouse', 'ledger'],
    seed: { order: 'SYN-RETURN-001', condition: 'sealed', rejectedCondition: 'used' },
    expected: { refundedCents: 1800, sameReceipt: true, rejected: 'RETURN_REJECTED', entryCount: 1, settlement: 'synthetic' },
  },
  {
    id: 'merchant-settlement', title: '商家对账与模拟结算', systems: ['orders', 'ledger', 'merchant'],
    seed: { statement: 'SYN-STMT-001', merchant: 'SYN-MERCHANT-01' },
    expected: { netSales: 60000, commission: 3000, receivable: 54500, reconciled: true, currency: 'CNY', settlement: 'synthetic' },
  },
  {
    id: 'cross-border', title: '跨境商品履约与合规门禁', systems: ['orders', 'customs', 'fulfillment'],
    seed: { order: 'SYN-EXPORT-001', validDocs: ['DEMO_INVOICE', 'DEMO_DECLARATION'], invalidDocs: ['DEMO_INVOICE'] },
    expected: { blocked: 'DOCUMENTS_REQUIRED', declarationAccepted: true, deliveryCents: 1400, currency: 'CNY', network: 'loopback-only' },
  },
];

export const scenarioInfo = row => ({
  id: row.id, title: row.title, systems: row.systems, synthetic: true, expected: row.expected,
});
