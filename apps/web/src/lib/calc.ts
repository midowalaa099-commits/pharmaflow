/** Client-side previews only. The API recomputes every amount; these just keep the UI honest while typing. */
const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const MONEY = /^\d+(\.\d{1,2})?$/;
export const isMoney = (s: string) => MONEY.test(s.trim());

export interface PurchaseLine { quantity: string; unitCost: string }
export function purchasePreview(lines: PurchaseLine[], discount: string, paid: string) {
  const lineTotals = lines.map((l) => r2((Number(l.quantity) || 0) * (Number(l.unitCost) || 0)));
  const subtotal = r2(lineTotals.reduce((a, b) => a + b, 0));
  const disc = Number(discount) || 0;
  const total = r2(Math.max(subtotal - disc, 0));
  return { lineTotals, subtotal, total, discountTooHigh: disc > subtotal, paidTooHigh: (Number(paid) || 0) > total };
}

/** Change due for a cash sale; null when the tendered amount is short. */
export function changeDue(total: number, tendered: string) {
  if (!tendered.trim()) return 0;
  const n = Number(tendered);
  if (!Number.isFinite(n) || n < total) return null;
  return r2(n - total);
}

export function discountFromPercent(subtotal: number, percent: number) {
  return r2((subtotal * percent) / 100);
}
