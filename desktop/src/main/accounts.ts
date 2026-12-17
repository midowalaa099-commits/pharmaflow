import type { Account } from '../shared/access';
import { normalize, unitsPerBox } from '../shared/units';
import { like } from './catalog';
import { type Batch, type Core, date, fail, int, list, oneOf, opt, type Party, type Product, str } from './core';
import { partySearch } from './sales';

const ACCOUNT_KEYS = ['drawer', 'safe', 'bank'] as const;
type Kind = 'customer' | 'supplier';

export interface PurchaseItemInput {
  productId: number; boxes: number; bonus: number; boxPrice: number; expiry: string | null; lot?: string;
  /** Distributor discount from the public price, or the box cost itself in piasters. */
  pct?: number; cost?: number;
}
export interface PurchaseInput {
  key: string; supplierId: number | null; invoiceNo?: string; date: string; items: PurchaseItemInput[];
  discount: number; extra: number; paid: number; account: Account;
}
export interface PartyRow extends Party { balance: number; last_at: string | null }

export const purchaseLine = (l: Pick<PurchaseItemInput, 'boxes' | 'boxPrice' | 'pct' | 'cost'>) =>
  l.cost !== undefined ? l.boxes * l.cost : Math.round((l.boxes * l.boxPrice * (100 - (l.pct ?? 0))) / 100);

export const accounts = (x: Core) => {
  const needParty = (kind: Kind) => x.need(kind === 'customer' ? 'customers' : 'purchases');

  return {
    'parties.search': (i: { kind: Kind; q?: string; debtOnly?: boolean; limit?: number }): PartyRow[] => {
      // The counter needs the customer list to sell on credit and to fill delivery addresses.
      if (i.kind === 'supplier') x.need('purchases'); else if (!x.can('customers')) x.need('sell');
      const m = like(i.q ?? '', 'p.search');
      return x.all<PartyRow>(
        `SELECT * FROM (SELECT p.id, p.kind, p.name, p.phone, p.address, p.note, p.credit_limit,
           (SELECT COALESCE(SUM(amount), 0) FROM ledger WHERE party_id = p.id) balance, (SELECT MAX(at) FROM ledger WHERE party_id = p.id) last_at
         FROM parties p WHERE p.kind = ? AND p.archived = 0${m.sql}) ${i.debtOnly ? 'WHERE balance <> 0 ORDER BY balance DESC' : 'ORDER BY name COLLATE NOCASE'} LIMIT ?`,
        i.kind, ...m.args, int(i.limit ?? 300, 'limit', 1, 5000));
    },
    'parties.save': (i: { id?: number; kind: Kind; name: string; phone?: string; address?: string; note?: string; creditLimit?: number | null; opening?: number }) => {
      const kind = oneOf(i.kind, ['customer', 'supplier'], 'النوع');
      if (kind === 'customer' && !i.id && !i.opening) { if (!x.can('customers')) x.need('sell'); } else needParty(kind);
      const name = str(i.name, 'الاسم');
      const phoneRaw = opt(i.phone, 'التليفون', 30);
      const phone = phoneRaw && normalize(phoneRaw);
      const twin = x.get<{ name: string }>('SELECT name FROM parties WHERE kind = ? AND archived = 0 AND id <> ? AND (name = ? OR phone = ?)', kind, i.id ?? 0, name, phone);
      if (twin) fail(`مسجل من قبل: ${twin.name}`);
      const data = {
        kind, name, phone, address: opt(i.address, 'العنوان'), note: opt(i.note, 'ملاحظة'),
        credit_limit: i.creditLimit === undefined || i.creditLimit === null ? null : int(i.creditLimit, 'حد الائتمان'), search: partySearch(name, phone),
      };
      if (i.id) {
        x.party(i.id, kind);
        x.run(`UPDATE parties SET ${Object.keys(data).map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...Object.values(data), i.id);
        return i.id;
      }
      const id = x.insert('parties', data);
      if (i.opening) x.ledger(id, 'opening', int(i.opening, 'الرصيد السابق'), null, 'رصيد سابق');
      return id;
    },
    'parties.archive': (i: { id: number; kind: Kind }) => {
      needParty(i.kind);
      const p = x.party(i.id, i.kind);
      if (x.balance(p.id) !== 0) fail('لا يمكن الحذف قبل تصفية الحساب');
      x.run('UPDATE parties SET archived = 1 WHERE id = ?', p.id);
      x.audit('حذف حساب', p.name);
    },
    'parties.statement': (i: { id: number; kind: Kind }) => {
      needParty(i.kind);
      const p = x.party(i.id, i.kind);
      return {
        party: { ...p, balance: x.balance(p.id) } as Party & { balance: number },
        rows: x.all<{ id: number; at: string; type: string; amount: number; ref_id: number | null; note: string | null; user: string; balance: number }>(
          `SELECT l.id, l.at, l.type, l.amount, l.ref_id, l.note, u.name user, SUM(l.amount) OVER (ORDER BY l.id) balance
           FROM ledger l JOIN users u ON u.id = l.user_id WHERE party_id = ? ORDER BY l.id DESC LIMIT 1000`, p.id),
      };
    },
    /** Settles a balance in whichever direction it stands, and never past zero: an extra digit is a typo, not a payment. */
    'parties.pay': (i: { id: number; kind: Kind; amount: number; account: Account; note?: string }) => {
      needParty(i.kind);
      const p = x.party(i.id, i.kind);
      const account = oneOf(i.account, ACCOUNT_KEYS, 'الخزينة');
      const balance = x.balance(p.id);
      if (balance === 0) fail('الحساب خالص، لا يوجد مبلغ للسداد');
      const amount = int(i.amount, 'المبلغ', 1);
      if (amount > Math.abs(balance)) fail('المبلغ أكبر من المتبقي في الحساب');
      const note = opt(i.note, 'ملاحظة');
      const signed = balance > 0 ? amount : -amount;
      x.ledger(p.id, 'payment', -signed, null, note);
      x.cash(account, i.kind, i.kind === 'customer' ? signed : -signed, { ref_id: p.id, note: note ?? p.name });
      return { balance: balance - signed };
    },

    'purchases.create': (i: PurchaseInput): { id: number } => {
      x.need('purchases');
      const key = str(i.key, 'key', 60);
      const again = x.get<{ id: number }>('SELECT id FROM purchases WHERE key = ?', key);
      if (again) return again;
      const when = date(i.date, 'تاريخ الفاتورة');
      if (when > x.today()) fail('تاريخ الفاتورة في المستقبل');
      const supplier = i.supplierId ? x.party(i.supplierId, 'supplier') : null;
      const invoiceNo = opt(i.invoiceNo, 'رقم الفاتورة', 40);
      if (supplier && invoiceNo && x.get('SELECT 1 FROM purchases WHERE supplier_id = ? AND invoice_no = ? AND cancelled_at IS NULL', supplier.id, invoiceNo)) fail('رقم هذه الفاتورة مسجل من قبل لنفس المورد');
      const lines = list(i.items, 'الفاتورة').map((l) => {
        const p = x.get<Product>('SELECT * FROM products WHERE id = ? AND archived = 0', l.productId) ?? fail('صنف غير موجود أو موقوف');
        const boxes = int(l.boxes, `كمية ${p.name}`, 0, 1e5);
        const bonus = int(l.bonus, `بونص ${p.name}`, 0, 1e5);
        if (boxes + bonus === 0) fail(`${p.name}: أدخل الكمية`);
        if (l.cost !== undefined) int(l.cost, `سعر شراء ${p.name}`);
        else if (typeof l.pct !== 'number' || !(l.pct >= 0 && l.pct <= 100)) fail(`${p.name}: نسبة الخصم غير صحيحة`);
        const expiry = l.expiry === null ? null : date(l.expiry, `صلاحية ${p.name}`);
        if (expiry && expiry < x.today()) fail(`${p.name}: تاريخ الصلاحية منتهي`);
        const boxPrice = int(l.boxPrice, `سعر ${p.name}`, 1);
        return { p, boxes, bonus, boxPrice, expiry, lot: opt(l.lot, 'رقم التشغيلة', 40), total: purchaseLine({ ...l, boxes, boxPrice }) };
      });
      const subtotal = lines.reduce((a, l) => a + l.total, 0);
      const discount = int(i.discount, 'خصم الفاتورة', 0, subtotal);
      const extra = int(i.extra, 'الإضافات');
      const total = subtotal - discount + extra;
      const paid = int(i.paid, 'المدفوع', 0);
      if (paid > total) fail('المدفوع أكبر من إجمالي الفاتورة');
      if (!supplier && paid !== total) fail('اختر المورد، أو سدد الفاتورة بالكامل');
      const account = paid ? oneOf(i.account, ACCOUNT_KEYS, 'الخزينة') : null;
      const id = x.insert('purchases', {
        key, at: x.now(), date: when, supplier_id: supplier?.id ?? null, invoice_no: invoiceNo, subtotal, discount, extra, total, paid, account, user_id: x.me(),
      });
      // The invoice discount, the extra charges and the free boxes all change what one box really cost.
      const factor = subtotal ? total / subtotal : 0;
      for (const l of lines) {
        const batchId = x.insert('batches', {
          product_id: l.p.id, expiry: l.expiry, lot: l.lot, box_cost: (l.total * factor) / (l.boxes + l.bonus), box_price: l.boxPrice,
          supplier_id: supplier?.id ?? null, created_at: x.now(),
        });
        x.move(batchId, (l.boxes + l.bonus) * unitsPerBox(l.p), 'purchase', { ref_id: id });
        x.insert('purchase_items', { purchase_id: id, product_id: l.p.id, batch_id: batchId, boxes: l.boxes, bonus: l.bonus, box_price: l.boxPrice, total: l.total });
        if (l.boxPrice !== l.p.box_price) {
          x.run('UPDATE products SET box_price = ? WHERE id = ?', l.boxPrice, l.p.id);
          x.audit('تغيير سعر من فاتورة شراء', `${l.p.name}: ${l.p.box_price / 100} ← ${l.boxPrice / 100}`);
        }
        x.run('DELETE FROM shortages WHERE product_id = ?', l.p.id);
      }
      if (supplier) x.ledger(supplier.id, 'purchase', total, id, invoiceNo);
      if (paid) {
        if (supplier) x.ledger(supplier.id, 'payment', -paid, id);
        x.cash(account!, 'purchase', -paid, { ref_id: id, note: supplier?.name ?? null });
      }
      return { id };
    },
    'purchases.list': (i: { from: string; to: string; q?: string }) => {
      x.need('purchases');
      const m = like(i.q ?? '', 's.search');
      return x.all<{ id: number; date: string; at: string; invoice_no: string | null; total: number; paid: number; cancelled_at: string | null; supplier: string | null; items: number }>(
        `SELECT p.id, p.date, p.at, p.invoice_no, p.total, p.paid, p.cancelled_at, s.name supplier, (SELECT COUNT(*) FROM purchase_items WHERE purchase_id = p.id) items
         FROM purchases p LEFT JOIN parties s ON s.id = p.supplier_id WHERE p.date >= ? AND p.date <= ?
         ${i.q?.trim() ? `AND (p.invoice_no = ? OR (1=1${m.sql}))` : ''} ORDER BY p.id DESC LIMIT 500`,
        date(i.from, 'من'), date(i.to, 'إلى'), ...(i.q?.trim() ? [i.q.trim(), ...m.args] : []));
    },
    'purchases.get': (i: { id: number }) => {
      x.need('purchases');
      return {
        purchase: x.get<{ id: number; date: string; at: string; invoice_no: string | null; subtotal: number; discount: number; extra: number; total: number; paid: number; cancelled_at: string | null; supplier: string | null; supplier_id: number | null; user: string }>(
          'SELECT p.*, s.name supplier, u.name user FROM purchases p LEFT JOIN parties s ON s.id = p.supplier_id JOIN users u ON u.id = p.user_id WHERE p.id = ?', i.id) ?? fail('الفاتورة غير موجودة'),
        items: x.all<{ id: number; name: string; boxes: number; bonus: number; box_price: number; total: number; expiry: string | null; lot: string | null }>(
          'SELECT pi.*, p.name, b.expiry, b.lot FROM purchase_items pi JOIN products p ON p.id = pi.product_id JOIN batches b ON b.id = pi.batch_id WHERE purchase_id = ? ORDER BY pi.id', i.id),
      };
    },
    /** For an invoice typed wrong: undone completely, as long as nothing from it has been sold or counted. */
    'purchases.cancel': (i: { id: number }) => {
      x.need('purchases');
      const p = x.get<{ id: number; supplier_id: number | null; total: number; paid: number; account: Account | null; cancelled_at: string | null }>('SELECT * FROM purchases WHERE id = ?', i.id) ?? fail('الفاتورة غير موجودة');
      if (p.cancelled_at) fail('الفاتورة ملغاة من قبل');
      const rows = x.all<{ batch_id: number; n: number; qty: number }>(
        'SELECT b.id batch_id, b.qty, (SELECT COUNT(*) FROM movements WHERE batch_id = b.id) n FROM purchase_items pi JOIN batches b ON b.id = pi.batch_id WHERE purchase_id = ?', p.id);
      if (rows.some((r) => r.n > 1)) fail('تم البيع أو الجرد من هذه الفاتورة، فلا يمكن إلغاؤها. استخدم مرتجع المورد');
      for (const r of rows) x.move(r.batch_id, -r.qty, 'purchase_cancel', { ref_id: p.id });
      if (p.supplier_id) x.ledger(p.supplier_id, 'purchase_cancel', -(p.total - p.paid), p.id);
      if (p.paid) x.cash(p.account!, 'purchase', p.paid, { ref_id: p.id, note: 'إلغاء فاتورة شراء' });
      x.run('UPDATE purchases SET cancelled_at = ? WHERE id = ?', x.now(), p.id);
      x.audit('إلغاء فاتورة شراء', String(p.id));
    },
    'supplier.return': (i: { key: string; supplierId: number; items: { batchId: number; qty: number }[]; amount: number; account: Account | null; note?: string }) => {
      x.need('purchases');
      const key = str(i.key, 'key', 60);
      const again = x.get<{ id: number }>('SELECT id FROM supplier_returns WHERE key = ?', key);
      if (again) return again;
      const s = x.party(i.supplierId, 'supplier');
      const amount = int(i.amount, 'قيمة المرتجع');
      const id = x.insert('supplier_returns', { key, at: x.now(), supplier_id: s.id, amount, cost: 0, account: i.account, note: opt(i.note, 'ملاحظة'), user_id: x.me() });
      let cost = 0;
      for (const l of list(i.items, 'المرتجع')) {
        x.get<Batch>('SELECT id FROM batches WHERE id = ?', l.batchId) ?? fail('التشغيلة غير موجودة');
        cost -= x.move(l.batchId, -int(l.qty, 'الكمية', 1, 1e7), 'supplier_return', { ref_id: id });
      }
      x.run('UPDATE supplier_returns SET cost = ? WHERE id = ?', cost, id);
      if (i.account) x.cash(oneOf(i.account, ACCOUNT_KEYS, 'الخزينة'), 'supplier_refund', amount, { ref_id: id, note: s.name });
      else x.ledger(s.id, 'return', -amount, id, opt(i.note, 'ملاحظة'));
      return { id };
    },

    'shift.current': () => {
      const s = x.get<{ id: number; user: string; opened_at: string; opening: number }>(
        'SELECT s.id, u.name user, s.opened_at, s.opening FROM shifts s JOIN users u ON u.id = s.user_id WHERE closed_at IS NULL');
      return s ? { ...s, expected: x.can('cash') ? drawer(x) : null } : null;
    },
    'shift.open': (i: { opening: number }) => {
      x.need('sell');
      if (x.get('SELECT 1 FROM shifts WHERE closed_at IS NULL')) fail('يوجد وردية مفتوحة بالفعل');
      const first = !x.get('SELECT 1 FROM shifts');
      const opening = int(i.opening, 'المبلغ في الدرج');
      const gap = opening - drawer(x);
      const id = x.insert('shifts', { user_id: x.me(), opened_at: x.now(), opening });
      x.cash('drawer', first ? 'deposit' : 'difference', gap, { note: first ? 'رصيد أول المدة' : 'فرق عند فتح الوردية' });
      return id;
    },
    'shift.close': (i: { counted: number; toSafe: number; note?: string }) => {
      x.need('sell');
      const id = x.shiftId();
      const counted = int(i.counted, 'المبلغ الفعلي في الدرج');
      const toSafe = int(i.toSafe, 'المحول للخزينة', 0);
      if (toSafe > counted) fail('المحول للخزينة أكبر من الموجود في الدرج');
      const expected = drawer(x);
      x.cash('drawer', 'difference', counted - expected, { note: 'فرق عند إغلاق الوردية' });
      x.cash('drawer', 'transfer', -toSafe, { note: 'إلى الخزينة الرئيسية' });
      x.cash('safe', 'transfer', toSafe, { note: 'من درج الكاشير' });
      x.run('UPDATE shifts SET closed_at = ?, closed_by = ?, expected = ?, counted = ?, note = ? WHERE id = ?', x.now(), x.me(), expected, counted, opt(i.note, 'ملاحظة'), id);
      return { expected, counted, difference: counted - expected };
    },
    'shift.list': () => {
      x.need('cash');
      return x.all<{ id: number; user: string; opened_at: string; closed_at: string; opening: number; expected: number; counted: number; sales: number; refunds: number; note: string | null }>(
        `SELECT s.id, u.name user, s.opened_at, s.closed_at, s.opening, s.expected, s.counted, s.note,
           (SELECT COALESCE(SUM(amount), 0) FROM cash WHERE shift_id = s.id AND type = 'sale') sales,
           (SELECT COALESCE(SUM(amount), 0) FROM cash WHERE shift_id = s.id AND type = 'refund') refunds
         FROM shifts s JOIN users u ON u.id = s.user_id WHERE closed_at IS NOT NULL ORDER BY s.id DESC LIMIT 200`);
    },

    'cash.overview': (i: { from: string; to: string }) => {
      x.need('cash');
      const balances = Object.fromEntries(ACCOUNT_KEYS.map((a) => [a, accountBalance(x, a)])) as Record<Account, number>;
      return {
        balances,
        rows: x.all<{ id: number; at: string; account: Account; type: string; amount: number; category: string | null; note: string | null; ref_id: number | null; user: string }>(
          'SELECT c.id, c.at, c.account, c.type, c.amount, c.category, c.note, c.ref_id, u.name user FROM cash c JOIN users u ON u.id = c.user_id WHERE c.at >= ? AND c.at <= ? ORDER BY c.id DESC LIMIT 1000',
          date(i.from, 'من'), `${date(i.to, 'إلى')} 99`),
        categories: x.all<{ v: string }>('SELECT DISTINCT category v FROM cash WHERE category IS NOT NULL ORDER BY 1').map((r) => r.v),
      };
    },
    'cash.move': (i: { type: 'expense' | 'deposit' | 'withdraw' | 'transfer'; account: Account; to?: Account; amount: number; category?: string; note?: string }) => {
      x.need('cash');
      const type = oneOf(i.type, ['expense', 'deposit', 'withdraw', 'transfer'], 'النوع');
      const account = oneOf(i.account, ACCOUNT_KEYS, 'الخزينة');
      const amount = int(i.amount, 'المبلغ', 1);
      const note = opt(i.note, 'ملاحظة');
      if (type !== 'deposit' && amount > accountBalance(x, account)) fail('الرصيد المتاح أقل من المبلغ المطلوب');
      if (type === 'expense') x.cash(account, type, -amount, { category: str(i.category, 'بند المصروف', 60), note });
      else if (type === 'deposit') x.cash(account, type, amount, { note });
      else if (type === 'withdraw') x.cash(account, type, -amount, { note });
      else {
        const to = oneOf(i.to, ACCOUNT_KEYS, 'التحويل إلى');
        if (to === account) fail('اختر خزينتين مختلفتين');
        x.cash(account, type, -amount, { note });
        x.cash(to, type, amount, { note });
      }
    },
  };
};

const accountBalance = (x: Core, account: Account) => x.get<{ b: number }>('SELECT COALESCE(SUM(amount), 0) b FROM cash WHERE account = ?', account)!.b;
const drawer = (x: Core) => accountBalance(x, 'drawer');
