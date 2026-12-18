export function rate({ grams, region } = {}) {
  if (!Number.isSafeInteger(grams) || grams <= 0 || grams > 30000 || !['local', 'remote'].includes(region)) {
    return { status: 400, code: 'INVALID_SHIPMENT' };
  }
  return { status: 200, currency: 'CNY', shippingCents: (region === 'local' ? 600 : 1200) +
    200 * Math.max(0, Math.ceil(grams / 1000) - 1) };
}
