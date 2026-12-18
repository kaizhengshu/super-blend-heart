export function availability({ onHand, reserved, requested } = {}) {
  if (![onHand, reserved, requested].every(Number.isSafeInteger) || onHand < 0 || reserved < 0 ||
      reserved > onHand || requested <= 0) return { status: 400, code: 'INVALID_QUANTITY' };
  const available = onHand - reserved;
  return { status: 200, available, canReserve: requested <= available };
}
