import type { Account } from '../shared/access';
import { normalize, priceOf, type Unit, unitSize, unitsOf, unitsPerBox } from '../shared/units';
import { like } from './catalog';
import { type Batch, type Core, date, fail, int, list, oneOf, opt, type Product, str } from './core';

export interface CartLine { productId: number; unit: Unit; qty: number; batchId?: number | null }
export interface Discount { type: 'amount' | 'percent'; value: number }
export interface SaleInput {
  key: string; lines: CartLine[]; discount: Discount; expectedTotal: number;
  method: 'cash' | 'bank' | 'credit' | 'delivery'; paidCash?: number; tendered?: number; customerId?: number | null; note?: string;
  delivery?: { name: string; phone: string; address: string; driver?: string; fee: number };
  patient?: string; doctor?: string;
}
interface Piece { batch: Batch; qty: number; gross: number; cost: number }
interface QuoteLine { pieces: Piece[]; gross: number; error: string | null; available: number }

export interface SaleRow {
  id: number; at: string; user: string; customer: string | null; customer_id: number | null; subtotal: number; discount: number; delivery_fee: number; total: number;
  paid_cash: number; paid_bank: number; credit: number; due: number; refunded: number; tendered: number | null; note: string | null;
  delivery: 'out' | 'done' | 'returned' | null; to_name: string | null; to_phone: string | null; to_address: string | null; driver: string | null; collected_at: string | null;
  patient: string | null; doctor: string | null;
}
export interface SaleItemRow {
  id: number; line: number; product_id: number; name: string; unit: Unit; unit_size: number; strips: number; pills: number;
  qty: number; gross: number; net: number; returned: number; expiry: string | null;
}

export const partySearch = (name: string, phone: string | null) => normalize(`${name} ${phone ?? ''}`);

/** Running totals are rounded, not the parts, so the parts always add up to exactly the whole. */
const share = (whole: number, done: number, part: number, of: number) =>
  of === 0 ? 0 : Math.round((whole * (done + part)) / of) - Math.round((whole * done) / of);

const SALE = `SELECT s.id, s.at, u.name user, c.name customer, s.customer_id, s.subtotal, s.discount, s.delivery_fee, s.total, s.paid_cash, s.paid_bank, s.credit,
  s.due, s.refunded, s.tendered, s.note, s.delivery, s.to_name, s.to_phone, s.to_address, s.driver, s.collected_at, s.patient, s.doctor
  FROM sales s JOIN users u ON u.id = s.user_id LEFT JOIN parties c ON c.id = s.customer_id`;

export const sales = (x: Core) => {
  /** First expiring first, but whole boxes before broken ones: nobody can hand over a box made of loose strips. */
  function allocate(p: Product, unit: Unit, want: number, used: Map<number, number>, batchId?: number | null): QuoteLine {
    const size = unitSize(unit, p);
    const batches = x.all<Batch>(
      `SELECT * FROM batches WHERE product_id = ? AND qty > 0 AND (expiry IS NULL OR expiry >= ?) ${batchId ? 'AND id = ?' : ''} ORDER BY expiry IS NULL, expiry, id`,
      p.id, x.today(), ...(batchId ? [batchId] : []));
    const free = (b: Batch) => b.qty - (used.get(b.id) ?? 0);
    const available = batches.reduce((a, b) => a + free(b), 0);
    if (want > available) return { pieces: [], gross: priceOf(want, p.box_price, p), error: 'الكمية غير متاحة', available };
    const taken = new Map<Batch, number>();
    let left = want;
    for (const whole of [true, false]) {
      for (const b of batches) {
        const can = whole ? Math.floor(free(b) / size) * size : free(b);
        const n = Math.min(left, can);
        if (n <= 0) continue;
        taken.set(b, (taken.get(b) ?? 0) + n);
        used.set(b.id, (used.get(b.id) ?? 0) + n);
        left -= n;
      }
    }
    const pieces = batches.filter((b) => taken.has(b)).map((batch) => {
      const qty = taken.get(batch)!;
      return { batch, qty, gross: priceOf(qty, batch.box_price, p), cost: Math.round((qty * batch.box_cost) / unitsPerBox(p)) };
    });
    // Same price everywhere: price the line as a whole, so splitting it over batches never moves a piaster.
    if (pieces.every((q) => q.batch.box_price === pieces[0].batch.box_price)) {
      const whole = priceOf(want, pieces[0].batch.box_price, p);
      let done = 0;
      for (const q of pieces) { q.gross = share(whole, done, q.qty, want); done += q.qty; }
    }
    return { pieces, gross: pieces.reduce((a, q) => a + q.gross, 0), error: null, available };
  }

  function price(lines: CartLine[], discount: Discount) {
    const used = new Map<number, number>();
    // Lines pinned to a batch choose first, otherwise an automatic line could take the pack in the customer's hand.
    const order = lines.map((l, n) => ({ l, n })).sort((a, b) => Number(!!b.l.batchId) - Number(!!a.l.batchId));
    const out: (QuoteLine & { product: Product })[] = [];
    for (const { l, n } of order) {
      const p = x.get<Product>('SELECT * FROM products WHERE id = ? AND archived = 0', l.productId) ?? fail('صنف غير موجود أو موقوف');
      const unit = oneOf(l.unit, unitsOf(p), p.name);
      out[n] = { product: p, ...allocate(p, unit, int(l.qty, `كمية ${p.name}`, 1, 100000) * unitSize(unit, p), used, l.batchId) };
    }
    const subtotal = out.reduce((a, l) => a + l.gross, 0);
    const value = discount.type === 'percent'
      ? (typeof discount.value === 'number' && discount.value >= 0 && discount.value <= 100 ? Math.round((subtotal * discount.value) / 100) : fail('نسبة الخصم غير صحيحة'))
      : int(discount.value, 'الخصم');
    return { lines: out, subtotal, discount: value };
  }

  function checkDiscount(subtotal: number, discount: number) {
    if (discount === 0) return null;
    if (!x.can('discount')) return 'ليس لديك صلاحية عمل خصم';
    if (discount > subtotal) return 'الخصم أكبر من قيمة الفاتورة';
    const max = Number(x.setting('max_discount'));
    if (!x.can('admin') && discount > Math.round((subtotal * max) / 100)) return `أقصى خصم مسموح ${max}%`;
    return null;
  }

  const saleRow = (id: number) => {
    const s = x.get<SaleRow & { user_id: number }>(`${SALE.replace('SELECT', 'SELECT s.user_id,')} WHERE s.id = ?`, id) ?? fail('الفاتورة غير موجودة');
    if (!x.can('sales') && !x.can('returns') && s.user_id !== x.user?.id) fail('هذه الفاتورة لمستخدم آخر');
    return s;
  };
  const itemsOf = (id: number) => x.all<SaleItemRow & { cost: number; batch_id: number }>(
    'SELECT si.*, b.expiry FROM sale_items si JOIN batches b ON b.id = si.batch_id WHERE sale_id = ? ORDER BY line, si.id', id);

  /** Gives back part of the sale. Each item returns its own share of the discount, and the shares add up exactly. */
  function refund(saleId: number, parts: { saleItemId: number; qty: number; restock: boolean }[], method: 'cash' | 'bank' | 'credit' | 'due', reason: string | null) {
    const items = new Map(itemsOf(saleId).map((r) => [r.id, r]));
    const returnId = x.insert('returns', { sale_id: saleId, at: x.now(), refund: 0, method, reason, user_id: x.me() });
    let total = 0;
    for (const part of parts) {
      const it = items.get(part.saleItemId) ?? fail('الصنف ليس من هذه الفاتورة');
      const qty = int(part.qty, `كمية ${it.name}`, 1, 1e7);
      if (qty > it.qty - it.returned) fail(`${it.name}: الكمية أكبر من المتبقي في الفاتورة`);
      const money = share(it.net, it.returned, qty, it.qty);
      const cost = share(it.cost, it.returned, qty, it.qty);
      const restocked = part.restock && (!it.expiry || it.expiry >= x.today());
      it.returned += qty;
      x.run('UPDATE sale_items SET returned = returned + ? WHERE id = ?', qty, it.id);
      x.insert('return_items', { return_id: returnId, sale_item_id: it.id, qty, refund: money, cost, restocked: restocked ? 1 : 0 });
      if (restocked) x.move(it.batch_id, qty, 'return', { ref_id: saleId, cost });
      total += money;
    }
    x.run('UPDATE returns SET refund = ? WHERE id = ?', total, returnId);
    x.run('UPDATE sales SET refunded = refunded + ?, due = due - ? WHERE id = ?', total, method === 'due' ? total : 0, saleId);
    return total;
  }

  return {
    'sales.quote': (i: { lines: CartLine[]; discount: Discount }) => {
      x.need('sell');
      const q = price(i.lines, i.discount);
      const discountError = checkDiscount(q.subtotal, q.discount);
      return {
        subtotal: q.subtotal, discount: q.discount, total: Math.max(0, q.subtotal - q.discount), discountError,
        controlled: q.lines.some((l) => l.product.controlled),
        lines: q.lines.map((l) => ({
          gross: l.gross, error: l.error, available: l.available,
          pieces: l.pieces.map((p) => ({ batchId: p.batch.id, expiry: p.batch.expiry, qty: p.qty, boxPrice: p.batch.box_price })),
        })),
      };
    },

    'sales.create': (i: SaleInput): { id: number; change: number } => {
      x.need('sell');
      const key = str(i.key, 'key', 60);
      // The same cart sent twice (double click, or a retry after a freeze) is the same sale.
      const again = x.get<{ id: number; total: number; tendered: number | null }>('SELECT id, total, tendered FROM sales WHERE key = ?', key);
      if (again) return { id: again.id, change: again.tendered === null ? 0 : again.tendered - again.total };

      const shift = x.shiftId();
      const q = price(list(i.lines, 'الفاتورة', 300), i.discount);
      for (const l of q.lines) if (l.error) fail(`${l.product.name}: ${l.error}`);
      const discountError = checkDiscount(q.subtotal, q.discount);
      if (discountError) fail(discountError);
      const method = oneOf(i.method, ['cash', 'bank', 'credit', 'delivery'], 'طريقة الدفع');
      const d = method === 'delivery' ? i.delivery ?? fail('أدخل بيانات التوصيل') : null;
      const fee = d ? int(d.fee, 'رسوم التوصيل', 0, 1e7) : 0;
      const total = q.subtotal - q.discount + fee;
      if (total !== i.expectedTotal) fail('تغير السعر أو الكمية. راجع الإجمالي ثم أكمل البيع');
      if (q.lines.some((l) => l.product.controlled) && (!opt(i.patient, 'المريض') || !opt(i.doctor, 'الطبيب'))) fail('يوجد صنف جدول: اكتب اسم المريض واسم الطبيب');

      let customerId = i.customerId ? x.party(i.customerId, 'customer').id : null;
      const to = d && { name: str(d.name, 'اسم المستلم'), phone: normalize(str(d.phone, 'التليفون', 30)), address: str(d.address, 'العنوان', 300), driver: opt(d.driver, 'الطيار') };
      if (to && !customerId) {
        // Remember the person, so next time the phone number brings back the name and the address.
        customerId = x.get<{ id: number }>("SELECT id FROM parties WHERE kind = 'customer' AND archived = 0 AND phone = ?", to.phone)?.id
          ?? x.insert('parties', { kind: 'customer', name: to.name, phone: to.phone, address: to.address, search: partySearch(to.name, to.phone) });
      }

      let cash = 0, bank = 0, credit = 0, due = 0, tendered: number | null = null;
      if (method === 'cash') {
        tendered = int(i.tendered ?? total, 'المبلغ المدفوع');
        if (tendered < total) fail('المبلغ المدفوع أقل من الإجمالي');
        cash = total;
      } else if (method === 'bank') bank = total;
      else if (method === 'delivery') due = total;
      else {
        cash = int(i.paidCash ?? 0, 'المدفوع الآن', 0, total);
        credit = total - cash;
        const c = x.party(customerId ?? fail('اختر العميل أولًا للبيع الآجل'), 'customer');
        if (c.credit_limit !== null && x.balance(c.id) + credit > c.credit_limit && !x.can('admin')) fail(`تجاوز حد الائتمان للعميل ${c.name}`);
      }

      const id = x.insert('sales', {
        key, at: x.now(), shift_id: shift, user_id: x.me(), customer_id: customerId, subtotal: q.subtotal, discount: q.discount, delivery_fee: fee, total,
        cost: q.lines.reduce((a, l) => a + l.pieces.reduce((b, p) => b + p.cost, 0), 0),
        paid_cash: cash, paid_bank: bank, credit, due, tendered, note: opt(i.note, 'ملاحظة'),
        delivery: to ? 'out' : null, to_name: to?.name ?? null, to_phone: to?.phone ?? null, to_address: to?.address ?? null, driver: to?.driver ?? null,
        patient: opt(i.patient, 'المريض'), doctor: opt(i.doctor, 'الطبيب'),
      });
      let done = 0;
      q.lines.forEach((l, line) => {
        for (const p of l.pieces) {
          x.insert('sale_items', {
            sale_id: id, line, product_id: l.product.id, batch_id: p.batch.id, name: l.product.name, unit: i.lines[line].unit,
            unit_size: unitSize(i.lines[line].unit, l.product), strips: l.product.strips, pills: l.product.pills,
            qty: p.qty, gross: p.gross, net: p.gross - share(q.discount, done, p.gross, q.subtotal), cost: p.cost,
          });
          done += p.gross;
          x.move(p.batch.id, -p.qty, 'sale', { ref_id: id, cost: -p.cost });
        }
      });
      x.cash('drawer', 'sale', cash, { ref_id: id });
      x.cash('bank', 'sale', bank, { ref_id: id });
      if (credit) x.ledger(customerId!, 'sale', credit, id);
      return { id, change: tendered === null ? 0 : tendered - total };
    },

    'sales.list': (i: { from: string; to: string; q?: string; delivery?: boolean }) => {
      x.need('sell');
      const q = (i.q ?? '').trim();
      const number = /^\d{1,9}$/.test(q) ? Number(q) : null;
      const m = like(q, 'p.search');
      const who = like(q, 'c.search');
      const where = number !== null ? ' AND s.id = ?' : q ? ` AND ((1=1${who.sql}) OR s.id IN (SELECT si.sale_id FROM sale_items si JOIN products p ON p.id = si.product_id WHERE 1=1${m.sql}))` : '';
      const args = number !== null ? [number] : q ? [...who.args, ...m.args] : [];
      const mine = x.can('sales') || x.can('returns') ? '' : ` AND s.user_id = ${x.me()}`;
      // An invoice number finds the invoice whatever its date is.
      // Money still with a driver stays on the delivery page until it is settled, however old.
      const range = number !== null ? '' : ` AND ((s.at >= ? AND s.at <= ?)${i.delivery ? " OR s.delivery = 'out'" : ''})`;
      return x.all<SaleRow>(`${SALE} WHERE 1=1${range}${where}${mine}${i.delivery ? ' AND s.delivery IS NOT NULL' : ''} ORDER BY s.id DESC LIMIT 500`,
        ...(number !== null ? [] : [date(i.from, 'من'), `${date(i.to, 'إلى')} 99`]), ...args);
    },
    'sales.get': (i: { id: number }) => ({
      sale: saleRow(i.id) as SaleRow,
      items: itemsOf(i.id).map(({ cost: _c, batch_id: _b, ...r }) => r as SaleItemRow),
      returns: x.all<{ id: number; at: string; refund: number; method: string; reason: string | null; user: string }>(
        'SELECT r.id, r.at, r.refund, r.method, r.reason, u.name user FROM returns r JOIN users u ON u.id = r.user_id WHERE sale_id = ? ORDER BY r.id', i.id),
    }),

    'sales.return': (i: { saleId: number; parts: { saleItemId: number; qty: number; restock: boolean }[]; method: 'cash' | 'bank' | 'credit'; reason?: string }) => {
      x.need('returns');
      const s = saleRow(i.saleId);
      const method = s.delivery === 'out' ? 'due' as const : oneOf(i.method, ['cash', 'bank', 'credit'], 'طريقة الرد');
      const back = x.get<{ b: number }>("SELECT COALESCE(SUM(refund), 0) b FROM returns WHERE sale_id = ? AND method IN ('cash','bank')", s.id)!.b;
      const total = refund(s.id, list(i.parts, 'المرتجع'), method, opt(i.reason, 'السبب'));
      if (method === 'credit') x.ledger(s.customer_id ?? fail('هذه الفاتورة بدون عميل، اختر الرد نقدًا'), 'return', -total, s.id);
      if (method === 'cash' || method === 'bank') {
        // Whoever bought on credit must not walk out with cash while the debt stays.
        if (total > s.paid_cash + s.paid_bank - back) fail('المبلغ المدفوع في هذه الفاتورة أقل من قيمة المرتجع. اختر الخصم من حساب العميل');
        x.cash(method === 'cash' ? 'drawer' : 'bank', 'refund', -total, { ref_id: s.id });
      }
      return { refund: total };
    },

    'delivery.settle': (i: { saleId: number; method: 'cash' | 'bank' | 'credit' }) => {
      x.need('sell');
      const s = x.get<SaleRow>(`${SALE} WHERE s.id = ?`, i.saleId) ?? fail('الفاتورة غير موجودة');
      if (s.delivery !== 'out') fail('تم تسجيل هذا الطلب من قبل');
      const column = { cash: 'paid_cash', bank: 'paid_bank', credit: 'credit' }[oneOf(i.method, ['cash', 'bank', 'credit'], 'طريقة الدفع')];
      if (i.method === 'credit') x.need('customers');
      x.run(`UPDATE sales SET delivery = 'done', ${column} = due, due = 0, collected_at = ? WHERE id = ?`, x.now(), s.id);
      if (i.method === 'credit') x.ledger(s.customer_id!, 'sale', s.due, s.id);
      else x.cash(i.method === 'cash' ? 'drawer' : 'bank' as Account, 'sale', s.due, { ref_id: s.id });
    },
    'delivery.cancel': (i: { saleId: number; reason?: string }) => {
      x.need('sell');
      const s = x.get<SaleRow>(`${SALE} WHERE s.id = ?`, i.saleId) ?? fail('الفاتورة غير موجودة');
      if (s.delivery !== 'out') fail('تم تسجيل هذا الطلب من قبل');
      const parts = itemsOf(s.id).filter((r) => r.qty > r.returned).map((r) => ({ saleItemId: r.id, qty: r.qty - r.returned, restock: true }));
      if (parts.length) refund(s.id, parts, 'due', opt(i.reason, 'السبب') ?? 'الطلب لم يُستلم');
      x.run("UPDATE sales SET delivery = 'returned', due = 0, collected_at = ? WHERE id = ?", x.now(), s.id);
    },
    'delivery.drivers': () => x.all<{ v: string }>('SELECT DISTINCT driver v FROM sales WHERE driver IS NOT NULL ORDER BY 1').map((r) => r.v),
  };
};
