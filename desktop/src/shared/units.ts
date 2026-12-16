// Stock is counted in the smallest unit the product can be sold in (the "base" unit, usually one pill).
// Money is always whole piasters, so nothing is ever lost to floating point.
export type Unit = 'box' | 'strip' | 'pill';
export interface Pack { strips: number; pills: number }

export const UNIT_NAME: Record<Unit, string> = { box: 'علبة', strip: 'شريط', pill: 'قرص' };

export const unitsPerBox = (p: Pack) => p.strips * p.pills;
export const unitSize = (u: Unit, p: Pack) => (u === 'box' ? p.strips * p.pills : u === 'strip' ? p.pills : 1);

/** A bottle has only boxes, ampoules have boxes and strips, tablets have all three. */
export function unitsOf(p: Pack): Unit[] {
  const units: Unit[] = ['box'];
  if (p.strips > 1) units.push('strip');
  if (p.pills > 1) units.push('pill');
  return units;
}

export function splitQty(base: number, p: Pack) {
  const n = Math.abs(base);
  const box = Math.floor(n / unitsPerBox(p));
  const rest = n - box * unitsPerBox(p);
  const strip = p.strips > 1 ? Math.floor(rest / p.pills) : 0;
  return { box, strip, pill: rest - strip * p.pills };
}

export function qtyText(base: number, p: Pack): string {
  const q = splitQty(base, p);
  const parts = (['box', 'strip', 'pill'] as Unit[]).filter((u) => q[u]).map((u) => `${q[u]} ${UNIT_NAME[u]}`);
  return (base < 0 ? 'ناقص ' : '') + (parts.join(' و') || '0');
}

export const priceOf = (base: number, boxPrice: number, p: Pack) => Math.round((base * boxPrice) / unitsPerBox(p));

export const egp = (piasters: number) =>
  (piasters / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const latinDigits = (s: string) =>
  s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)).replace(/٫/g, '.');

/** "12.5" or "١٢٫٥" to 1250 piasters; null when it is not an amount. */
export function parseEgp(text: string): number | null {
  const s = latinDigits(text).replace(/[,٬\s]/g, '');
  if (!/^(\d+\.?\d{0,2}|\.\d{1,2})$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

export function parseNum(text: string): number | null {
  const s = latinDigits(text).trim();
  return /^(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : null;
}

/** "3/27", "03-2027" or "0327" to the last day of that month, which is when the medicine expires. */
export function parseExpiry(text: string): string | null {
  const s = latinDigits(text).trim();
  const m = /^(\d{1,2})\s*[/\-. ]\s*(\d{4}|\d{2})$/.exec(s) ?? /^(\d{2})(\d{4}|\d{2})$/.exec(s);
  if (!m) return null;
  const month = Number(m[1]);
  const year = Number(m[2]) + (m[2].length === 2 ? 2000 : 0);
  if (month < 1 || month > 12 || year < 2000 || year > 2099) return null;
  return endOfMonth(year, month);
}

export const endOfMonth = (year: number, month: number) =>
  `${year}-${String(month).padStart(2, '0')}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;

export const expiryText = (date: string | null) => (date ? `${date.slice(5, 7)}/${date.slice(0, 4)}` : 'بدون');

/** Spelling differences people do not notice: أ/ا, ة/ه, ى/ي, case and diacritics. */
export const normalize = (s: string) =>
  latinDigits(s).toLowerCase().replace(/[ً-ْـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
