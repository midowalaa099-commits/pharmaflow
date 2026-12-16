import type { SaleItemRow, SaleRow } from '../main/sales';
import { ean13Svg } from '../shared/gs1';
import { egp, qtyText, UNIT_NAME } from '../shared/units';
import { api, dateText, native, timeText } from './lib';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// Tahoma is on every Windows since XP and stays readable on thermal paper.
const page = (css: string, body: string) =>
  `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>*{box-sizing:border-box;margin:0}body{font-family:Tahoma,Arial,sans-serif;color:#000;background:#fff}b,.n{unicode-bidi:isolate}.n{direction:ltr;display:inline-block;white-space:nowrap}${css}</style>${body}</html>`;

/** Rows that came from one cart line are printed as the customer bought them: "2 strips", not two half lines. */
export function receiptLines(items: SaleItemRow[]) {
  const lines = new Map<number, { name: string; qty: number; gross: number; unit: string; size: number; strips: number; pills: number }>();
  for (const i of items) {
    const l = lines.get(i.line);
    if (l) { l.qty += i.qty; l.gross += i.gross; } else lines.set(i.line, { name: i.name, qty: i.qty, gross: i.gross, unit: UNIT_NAME[i.unit], size: i.unit_size, strips: i.strips, pills: i.pills });
  }
  return [...lines.values()];
}

export async function printReceipt(saleId: number) {
  const [{ sale: s, items }, set] = await Promise.all([api['sales.get']({ id: saleId }), api['settings.get']()]);
  const width = Number(set.receipt_width) || 80;
  const lines = receiptLines(items);
  const html = receiptHtml(s, lines, set, width);
  await native.print({ html, widthMm: width, heightMm: 'roll', printer: set.receipt_printer, silent: !!set.receipt_printer });
}

function receiptHtml(s: SaleRow, lines: ReturnType<typeof receiptLines>, set: Awaited<ReturnType<(typeof api)['settings.get']>>, width: number) {
  const row = (label: string, value: number, strong = false) => `<div class="r${strong ? ' t' : ''}"><span>${label}</span><span class="n">${egp(value)}</span></div>`;
  return page(
    `body{width:${width - 8}mm;margin:2mm auto;font-size:${width > 60 ? 12 : 10.5}px;line-height:1.45}h1{font-size:1.5em;text-align:center}.c{text-align:center}.r{display:flex;justify-content:space-between;gap:6px}.t{font-size:1.4em;font-weight:bold}hr{border:0;border-top:1px dashed #000;margin:1.5mm 0}.i{margin-bottom:1mm}`,
    `<h1>${esc(set.pharmacy_name)}</h1>${set.address ? `<div class="c">${esc(set.address)}</div>` : ''}${set.phone ? `<div class="c n" style="display:block">${esc(set.phone)}</div>` : ''}<hr>
    <div class="r"><span>فاتورة <span class="n">${s.id}</span></span><span class="n">${dateText(s.at)}</span><span>${timeText(s.at)}</span></div><div>البائع: ${esc(s.user)}</div>${s.customer && !s.delivery ? `<div>العميل: ${esc(s.customer)}</div>` : ''}
    ${s.delivery ? `<hr><b>توصيل إلى: ${esc(s.to_name)}</b><div>${esc(s.to_address)}</div><div>ت: <span class="n">${esc(s.to_phone)}</span></div>${s.driver ? `<div>الطيار: ${esc(s.driver)}</div>` : ''}` : ''}<hr>
    ${lines.map((l) => `<div class="i"><div>${esc(l.name)}</div><div class="r"><span>${l.qty % l.size === 0 ? `<span class="n">${l.qty / l.size}</span> ${l.unit}` : esc(qtyText(l.qty, l))}</span><span class="n">${egp(l.gross)}</span></div></div>`).join('')}<hr>
    ${s.discount || s.delivery_fee ? row('المجموع', s.subtotal) : ''}${s.discount ? row('الخصم', -s.discount) : ''}${s.delivery_fee ? row('التوصيل', s.delivery_fee) : ''}${row('الإجمالي', s.total, true)}
    ${s.tendered !== null && s.tendered > s.total ? row('المدفوع', s.tendered) + row('الباقي', s.tendered - s.total) : ''}${s.credit ? row('متبقي على الحساب', s.credit) : ''}${s.refunded ? row('تم رد', -s.refunded) : ''}
    ${set.receipt_footer ? `<hr><div class="c">${esc(set.receipt_footer)}</div>` : ''}`);
}

export async function printLabels(p: { name: string; price: number; code: string }, copies: number) {
  const set = await api['settings.get']();
  const w = Number(set.label_width), h = Number(set.label_height);
  // 113 bar widths of exactly 2 dots (0.25 mm) on the usual 203 dpi label printer; anything in between blurs the bars.
  const bars = w < 31.25 ? w - 3 : Math.floor((w - 3) / 28.25) * 28.25;
  const html = page(
    `html{overflow:hidden}body{width:${w}mm;height:${h - 1}mm;padding:1mm 1.5mm 0;text-align:center;overflow:hidden;font-size:${h < 22 ? 7 : 8.5}px;line-height:1.2}.name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:bold}svg{display:block;width:${bars}mm;margin:0 auto;height:${h - 11}mm}`,
    `<div class="name" dir="auto">${esc(p.name)}</div>${/^\d{13}$/.test(p.code) ? ean13Svg(p.code) : ''}<div class="r"><span class="n">${esc(p.code)}</span> &nbsp; <b>${egp(p.price)} ج</b></div>`);
  await native.print({ html, widthMm: w, heightMm: h, printer: set.label_printer, silent: !!set.label_printer, copies });
}

export type Cell = string | number | null;
export interface Sheet { title: string; sub?: string; head: string[]; rows: Cell[][]; foot?: Cell[] }

export async function printSheet(t: Sheet) {
  const set = await api['settings.get']();
  const cells = (r: Cell[], tag: string) => `<tr>${r.map((c) => `<${tag}>${typeof c === 'number' ? `<span class="n">${c}</span>` : esc(c)}</${tag}>`).join('')}</tr>`;
  await native.print({
    widthMm: 210, printer: '', silent: false,
    html: page(
      'body{padding:4mm;font-size:12px}h1{font-size:18px}p{margin:1mm 0 4mm}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:1.5mm 2mm;text-align:right}th{background:#eee}tfoot td{font-weight:bold}thead{display:table-header-group}tr{break-inside:avoid}',
      `<h1>${esc(t.title)}</h1><p>${esc(set.pharmacy_name)} &nbsp; ${esc(t.sub ?? '')}</p><table><thead>${cells(t.head, 'th')}</thead><tbody>${t.rows.map((r) => cells(r, 'td')).join('')}</tbody>${t.foot ? `<tfoot>${cells(t.foot, 'td')}</tfoot>` : ''}</table>`),
  });
}

/** Excel runs cells that start with = + - @ as formulas, so a product name must never be able to start one. */
export const csvCell = (c: Cell) => {
  if (typeof c === 'number') return String(c);
  const s = c ?? '';
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};
export const saveSheet = (t: Sheet) => native.saveCsv({ name: t.title, csv: [t.head, ...t.rows, ...(t.foot ? [t.foot] : [])].map((r) => r.map(csvCell).join(',')).join('\r\n') });
