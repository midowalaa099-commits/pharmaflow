import { endOfMonth } from './units';

export interface Scan { code: string; expiry: string | null; lot: string | null }
const GS = '\x1d';

/** EAN-13, UPC-A and GTIN-14 are the same number with a different amount of leading zeros. */
export function canonicalCode(raw: string): string {
  const s = raw.trim();
  if (/^0\d{13}$/.test(s)) return s.slice(1);
  if (/^\d{12}$/.test(s)) return '0' + s;
  return s;
}

function gs1Date(v: string): string | null {
  const year = 2000 + Number(v.slice(0, 2));
  const month = Number(v.slice(2, 4));
  const day = Number(v.slice(4, 6));
  if (month < 1 || month > 12) return null;
  const last = endOfMonth(year, month); // day 00 means "end of that month"
  if (day === 0) return last;
  return day > Number(last.slice(8)) ? null : `${last.slice(0, 8)}${String(day).padStart(2, '0')}`;
}

/** Reads a plain barcode, or the GS1 DataMatrix printed on newer boxes: (01) product, (17) expiry, (10) lot, (21) serial. */
export function parseScan(raw: string): Scan {
  const s = raw.replace(/^\][A-Za-z]\d/, '').replace(/^\x1d/, '').trim();
  const plain = { code: canonicalCode(s), expiry: null, lot: null };
  if (!/^01\d{14}./.test(s) && !/^01\d{14}$/.test(s)) return plain;
  const out: Scan = { code: canonicalCode(s.slice(2, 16)), expiry: null, lot: null };
  const hasSeparator = s.includes(GS);
  let i = 16;
  while (i < s.length) {
    if (s[i] === GS) { i++; continue; }
    const ai = s.slice(i, i + 2);
    if (ai === '17' || ai === '11' || ai === '13' || ai === '15') {
      const v = s.slice(i + 2, i + 8);
      if (!/^\d{6}$/.test(v)) break;
      if (ai === '17') out.expiry = gs1Date(v);
      i += 8;
    } else if (ai === '10' || ai === '21') {
      // These fields have no fixed length. Without the separator there is no telling where they end, so nothing after here is trusted.
      if (!hasSeparator) break;
      const end = s.indexOf(GS, i);
      const v = s.slice(i + 2, end < 0 ? undefined : end);
      if (ai === '10') out.lot = v.slice(0, 20) || null;
      i = end < 0 ? s.length : end + 1;
    } else break;
  }
  return out;
}

/** In-store EAN-13 (prefix 20 is reserved for shops) for items that have no barcode of their own. */
export function internalBarcode(productId: number): string {
  const s = '20' + String(productId).padStart(10, '0');
  const sum = [...s].reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0);
  return s + ((10 - (sum % 10)) % 10);
}

export function ean13Svg(code: string): string {
  const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  const inv = (p: string) => [...p].map((b) => (b === '1' ? '0' : '1')).join('');
  const right = (d: string) => inv(L[Number(d)]);
  const left = (d: string, p: string) => (p === 'L' ? L[Number(d)] : [...right(d)].reverse().join(''));
  const parity = PARITY[Number(code[0])];
  const bits = '101' + [...code.slice(1, 7)].map((d, i) => left(d, parity[i])).join('') + '01010' + [...code.slice(7)].map(right).join('') + '101';
  const bars = [...bits].map((b, i) => (b === '1' ? `<rect x="${i + 9}" width="1" height="40"/>` : '')).join('');
  return `<svg viewBox="0 0 113 40" preserveAspectRatio="none" shape-rendering="crispEdges">${bars}</svg>`;
}
