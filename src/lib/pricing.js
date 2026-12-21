// Display-only math. The database recomputes everything inside place_order(),
// so a tampered browser can never change what the customer is charged.
// Keep this in sync with the SQL function.

export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function deliveryFee(subtotal, settings = {}) {
  const fee = Number(settings.delivery_fee ?? 0) || 0;
  const free = settings.free_delivery_from;
  if (free !== undefined && free !== null && free !== '' && subtotal >= Number(free)) return 0;
  return fee;
}

export function totals(subtotal, settings) {
  const sub = round2(subtotal);
  const fee = round2(deliveryFee(sub, settings));
  return { subtotal: sub, fee, total: round2(sub + fee) };
}
