const catalog = { mug: 2599, keyboard: 12999, cable: 1299 };
const campaigns = {
  SAVE10: { min: 5000, percentage: 10, cap: 1500, end: '2031-01-01T00:00:00Z' },
  ENDED: { min: 0, percentage: 15, cap: 2500, end: '2020-01-01T00:00:00Z' },
};

export function quote(body, now = Date.now()) {
  const { items, coupon } = body ?? {};
  if (!Array.isArray(items) || !items.length || items.length > 50) {
    return { status: 400, code: 'INVALID_ITEMS' };
  }
  let subtotal = 0;
  const counts = new Map();
  for (const item of items) {
    if (!item || typeof item.sku !== 'string' || !Object.hasOwn(catalog, item.sku) || !Number.isInteger(item.quantity) || item.quantity < 1) {
      return { status: 400, code: 'INVALID_ITEM' };
    }
    const count = (counts.get(item.sku) ?? 0) + item.quantity;
    if (count > 20) return { status: 400, code: 'QUANTITY_LIMIT' };
    counts.set(item.sku, count);
    subtotal += catalog[item.sku] * item.quantity;
  }
  if (coupon != null && typeof coupon !== 'string') return { status: 400, code: 'INVALID_COUPON' };
  const key = coupon?.trim().toUpperCase();
  if (key && !Object.hasOwn(campaigns, key)) return { status: 422, code: 'COUPON_UNKNOWN' };
  const campaign = key ? campaigns[key] : null;
  if (campaign && now >= Date.parse(campaign.end)) return { status: 422, code: 'COUPON_EXPIRED' };
  if (campaign && subtotal < campaign.min) return { status: 422, code: 'COUPON_MINIMUM', minimumCents: campaign.min };
  const discount = campaign ? Math.min(campaign.cap, Math.floor(subtotal * campaign.percentage / 100)) : 0;
  return { status: 200, currency: 'CNY', subtotalCents: subtotal, discountCents: discount, totalCents: subtotal - discount };
}
