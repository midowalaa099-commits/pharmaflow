import assert from 'node:assert/strict';
import test from 'node:test';
import { createApi } from '../src/main/api';
import { openDb } from '../src/main/db';
import { ROLES } from '../src/shared/access';

type Any = any;
function pharmacy() {
  const db = openDb(':memory:');
  const clock = { now: new Date(2026, 11, 16, 12, 0, 0) };
  const errors: unknown[] = [];
  const api = createApi(db, () => clock.now, (e) => errors.push(e));
  const ok = (name: string, input: unknown = {}): Any => {
    const r = api.call(name, input);
    assert.ok(r.ok, `${name}: ${r.ok ? '' : r.error} ${errors.map(String)}`);
    return r.data;
  };
  const no = (name: string, input: unknown, pattern: RegExp) => {
    const r = api.call(name, input);
    assert.ok(!r.ok, `${name} should have failed`);
    assert.match(r.error, pattern);
    assert.equal(errors.length, 0, String(errors[0]));
  };
  const setup = ok('app.setup', { pharmacy: 'صيدلية الشفاء', owner: 'أحمد', password: '1234' });
  let n = 0;
  const product = (over: Any = {}) => ok('products.save', { name: `Drug ${++n}`, strips: 3, pills: 10, boxPrice: 9000, minBoxes: 0, controlled: false, barcodes: [], ...over });
  const stock = (productId: number, qty: number, expiry: string | null = '2028-01-31', boxCost = 6000) => ok('stock.opening', { productId, qty, expiry, boxCost });
  const sell = (lines: Any[], over: Any = {}) => {
    const discount = over.discount ?? { type: 'amount', value: 0 };
    const q = ok('sales.quote', { lines, discount });
    return { key: `k${++n}`, lines, discount, method: 'cash', expectedTotal: q.total + (over.delivery?.fee ?? 0), ...over };
  };
  const qty = (id: number) => ok('products.get', { id }).product.stock;
  const drawer = () => ok('cash.overview', { from: '2026-01-01', to: '2027-12-31' }).balances.drawer;
  return { db, clock, api, ok, no, setup, product, stock, sell, qty, drawer, errors };
}

/** Facts that must hold after anything at all. */
function audit(p: ReturnType<typeof pharmacy>) {
  const none = (sql: string, why: string) => assert.deepEqual(p.db.prepare(sql).all(), [], why);
  none('SELECT b.id FROM batches b WHERE b.qty <> (SELECT COALESCE(SUM(qty),0) FROM movements WHERE batch_id = b.id)', 'stock equals its history');
  none('SELECT id FROM sales s WHERE total <> subtotal - discount + delivery_fee', 'total');
  none(`SELECT s.id FROM sales s WHERE subtotal <> (SELECT SUM(gross) FROM sale_items WHERE sale_id = s.id) OR subtotal - discount <> (SELECT SUM(net) FROM sale_items WHERE sale_id = s.id) OR cost <> (SELECT SUM(cost) FROM sale_items WHERE sale_id = s.id)`, 'items add up to the invoice');
  none(`SELECT s.id FROM sales s WHERE refunded <> (SELECT COALESCE(SUM(refund),0) FROM returns WHERE sale_id = s.id) OR refunded > subtotal - discount`, 'refunds');
  none(`SELECT s.id FROM sales s WHERE delivery IS NULL AND total <> paid_cash + paid_bank + credit + due`, 'payments');
  none(`SELECT s.id FROM sales s WHERE delivery = 'done' AND total - (SELECT COALESCE(SUM(refund),0) FROM returns WHERE sale_id = s.id AND method = 'due') <> paid_cash + paid_bank + credit`, 'delivery payments');
  none(`SELECT s.id FROM sales s WHERE paid_cash + paid_bank < (SELECT COALESCE(SUM(refund),0) FROM returns WHERE sale_id = s.id AND method IN ('cash','bank'))`, 'never refund more cash than was paid');
  none('SELECT id FROM sale_items si WHERE returned <> (SELECT COALESCE(SUM(qty),0) FROM return_items WHERE sale_item_id = si.id)', 'returned quantity');
  none('SELECT si.id FROM sale_items si WHERE si.returned = si.qty AND (SELECT SUM(refund) FROM return_items WHERE sale_item_id = si.id) <> si.net', 'a full return gives back the exact price');
}

test('sells boxes, strips and pills from one stock, with exact money', () => {
  const p = pharmacy();
  const d = p.product({ boxPrice: 10000 });
  p.stock(d.id, 60);
  p.ok('shift.open', { opening: 50000 });
  p.ok('sales.create', p.sell([{ productId: d.id, unit: 'strip', qty: 1 }, { productId: d.id, unit: 'pill', qty: 3 }], { tendered: 5000 }));
  assert.equal(p.qty(d.id), 47);
  assert.equal(p.drawer(), 50000 + 3333 + 1000);
  const three = p.ok('sales.quote', { lines: [{ productId: d.id, unit: 'strip', qty: 3 }], discount: { type: 'amount', value: 0 } });
  assert.equal(three.total, 10000, 'three strips cost exactly one box');
  audit(p);
});

test('first expiring goes first, whole boxes before broken ones, never expired', () => {
  const p = pharmacy();
  const d = p.product();
  p.stock(d.id, 40, '2027-01-31'); // 1 box + 1 strip
  p.stock(d.id, 60, '2028-01-31');
  const q = (lines: Any[]) => p.ok('sales.quote', { lines, discount: { type: 'amount', value: 0 } });
  assert.deepEqual(q([{ productId: d.id, unit: 'box', qty: 2 }]).lines[0].pieces.map((x: Any) => [x.expiry, x.qty]), [['2027-01-31', 30], ['2028-01-31', 30]]);
  assert.deepEqual(q([{ productId: d.id, unit: 'strip', qty: 1 }]).lines[0].pieces.map((x: Any) => x.expiry), ['2027-01-31']);
  p.clock.now = new Date(2027, 0, 31, 9);
  assert.equal(p.qty(d.id), 100, 'still sellable on the last day');
  p.clock.now = new Date(2027, 1, 1, 9);
  assert.equal(p.qty(d.id), 60);
  assert.equal(q([{ productId: d.id, unit: 'box', qty: 3 }]).lines[0].error, 'الكمية غير متاحة');
});

test('the same product on two lines cannot be sold twice over', () => {
  const p = pharmacy();
  const d = p.product();
  p.stock(d.id, 30);
  p.ok('shift.open', { opening: 0 });
  p.no('sales.create', { ...p.sell([{ productId: d.id, unit: 'box', qty: 1 }, { productId: d.id, unit: 'pill', qty: 1 }]) }, /غير متاحة/);
  assert.equal(p.qty(d.id), 30);
});

test('old and new price live side by side, and a chosen pack uses its own price', () => {
  const p = pharmacy();
  const d = p.product({ boxPrice: 5000 });
  p.stock(d.id, 30, '2027-06-30');
  p.ok('purchases.create', { key: 'a', supplierId: null, date: '2026-12-16', items: [{ productId: d.id, boxes: 2, bonus: 0, boxPrice: 6000, pct: 20, expiry: '2028-06-30' }], discount: 0, extra: 0, paid: 9600, account: 'safe' });
  const [oldB, newB] = p.ok('products.batches', { id: d.id });
  assert.deepEqual([oldB.box_price, newB.box_price], [5000, 6000]);
  const q = (batchId: number | null, n: number) => p.ok('sales.quote', { lines: [{ productId: d.id, unit: 'box', qty: n, batchId }], discount: { type: 'amount', value: 0 } }).total;
  assert.equal(q(null, 1), 5000);
  assert.equal(q(newB.id, 1), 6000);
  assert.equal(q(null, 2), 11000);
  // An automatic line listed first must not take the pack another line has pinned.
  const mixed = p.ok('sales.quote', { lines: [{ productId: d.id, unit: 'box', qty: 1 }, { productId: d.id, unit: 'box', qty: 1, batchId: oldB.id }], discount: { type: 'amount', value: 0 } });
  assert.deepEqual(mixed.lines.map((l: Any) => l.gross), [6000, 5000]);
});

test('a repeated or stale sale is not recorded twice or at the wrong price', () => {
  const p = pharmacy();
  const d = p.product();
  p.stock(d.id, 90);
  const s = p.sell([{ productId: d.id, unit: 'box', qty: 1 }], { tendered: 10000 });
  p.no('sales.create', s, /افتح الوردية/);
  p.ok('shift.open', { opening: 0 });
  const a = p.ok('sales.create', s);
  assert.deepEqual(p.ok('sales.create', s), a);
  assert.equal(a.change, 1000);
  assert.equal(p.qty(d.id), 60);
  p.no('sales.create', { ...s, key: 'other', expectedTotal: 8000 }, /تغير السعر/);
  p.no('sales.create', { ...s, key: 'other', tendered: 100 }, /أقل من الإجمالي/);
  for (const qty of [0, -1, 1.5, NaN, '1']) assert.equal(p.api.call('sales.create', { ...s, key: 'bad', lines: [{ productId: d.id, unit: 'box', qty }] }).ok, false);
  audit(p);
});

test('returns: exact refunds, no over-return, no cash for an unpaid debt, expired goods stay off the shelf', () => {
  const p = pharmacy();
  const d = p.product({ boxPrice: 10000 });
  p.stock(d.id, 300, '2027-01-31');
  p.ok('shift.open', { opening: 100000 });
  const c = p.ok('parties.save', { kind: 'customer', name: 'منى', phone: '٠١٠١٢٣٤٥٦٧٨' });
  const a = p.ok('sales.create', p.sell([{ productId: d.id, unit: 'strip', qty: 3 }], { discount: { type: 'percent', value: 7 } }));
  const item = p.ok('sales.get', { id: a.id }).items[0];
  const back = (saleId: number, saleItemId: number, qty: number, method = 'cash', restock = true) => ({ saleId, parts: [{ saleItemId, qty, restock }], method });
  const refunds = [7, 11, 12].map((q) => p.ok('sales.return', back(a.id, item.id, q)).refund);
  assert.equal(refunds.reduce((x, y) => x + y), 9300);
  p.no('sales.return', back(a.id, item.id, 1), /أكبر من المتبقي/);
  assert.equal(p.qty(d.id), 300);
  assert.equal(p.drawer(), 100000);

  const credit = p.ok('sales.create', p.sell([{ productId: d.id, unit: 'box', qty: 1 }], { method: 'credit', customerId: c, paidCash: 4000 }));
  const ci = p.ok('sales.get', { id: credit.id }).items[0];
  p.no('sales.return', back(credit.id, ci.id, 30), /حساب العميل/);
  p.ok('sales.return', back(credit.id, ci.id, 30, 'credit'));
  assert.equal(p.ok('parties.statement', { id: c, kind: 'customer' }).party.balance, -4000);
  p.no('parties.pay', { id: c, kind: 'customer', amount: 4001, account: 'drawer' }, /أكبر من المتبقي/);
  p.ok('parties.pay', { id: c, kind: 'customer', amount: 4000, account: 'drawer' });
  assert.equal(p.drawer(), 100000);

  const late = p.ok('sales.create', p.sell([{ productId: d.id, unit: 'box', qty: 1 }]));
  p.clock.now = new Date(2027, 1, 2);
  p.ok('sales.return', back(late.id, p.ok('sales.get', { id: late.id }).items[0].id, 30));
  assert.equal(p.db.prepare('SELECT qty FROM batches').pluck().get(), 270, 'expired goods are not put back');
  audit(p);
});

test('home delivery: cash arrives when collected, and an undelivered order goes back to stock', () => {
  const p = pharmacy();
  const d = p.product();
  p.stock(d.id, 300);
  p.ok('shift.open', { opening: 0 });
  const delivery = { name: 'سارة', phone: '01099999999', address: '5 شارع النيل', driver: 'كريم', fee: 2000 };
  const a = p.ok('sales.create', p.sell([{ productId: d.id, unit: 'box', qty: 2 }], { method: 'delivery', delivery }));
  const b = p.ok('sales.create', p.sell([{ productId: d.id, unit: 'box', qty: 1 }], { method: 'delivery', delivery }));
  assert.equal(p.drawer(), 0);
  assert.equal(p.qty(d.id), 210);
  assert.equal(p.ok('parties.search', { kind: 'customer', q: '01099999999' }).length, 1, 'remembered once');
  p.ok('sales.return', { saleId: a.id, parts: [{ saleItemId: p.ok('sales.get', { id: a.id }).items[0].id, qty: 30, restock: true }], method: 'cash' });
  assert.equal(p.drawer(), 0, 'a return at the door only lowers what is collected');
  p.ok('delivery.settle', { saleId: a.id, method: 'cash' });
  assert.equal(p.drawer(), 9000 + 2000);
  p.no('delivery.settle', { saleId: a.id, method: 'cash' }, /من قبل/);
  p.ok('delivery.cancel', { saleId: b.id });
  assert.equal(p.qty(d.id), 270);
  const r = p.ok('reports.summary', { from: '2026-12-16', to: '2026-12-16' });
  assert.equal(r.revenue, 11000);
  assert.equal(r.gross, 11000 - 6000);
  assert.equal(r.days[0].total, 11000);
  assert.equal(p.ok('home.summary').sales.total, 11000);
  audit(p);
});

test('purchase: distributor discount, bonus, supplier balance, cancel and supplier return', () => {
  const p = pharmacy();
  const d = p.product({ boxPrice: 10000 });
  p.ok('shift.open', { opening: 0 });
  const s = p.ok('parties.save', { kind: 'supplier', name: 'المتحدة', opening: 5000 });
  const inv = { key: 'p1', supplierId: s, invoiceNo: '77', date: '2026-12-16', items: [{ productId: d.id, boxes: 10, bonus: 2, boxPrice: 12000, pct: 25, expiry: '2028-01-31', lot: 'A' }], discount: 9000, extra: 3000, paid: 20000, account: 'safe' };
  const a = p.ok('purchases.create', inv);
  assert.deepEqual(p.ok('purchases.create', inv), a);
  p.no('purchases.create', { ...inv, key: 'p2' }, /مسجل من قبل/);
  p.no('purchases.create', { ...inv, key: 'p3', invoiceNo: '78', items: [{ ...inv.items[0], expiry: '2026-11-30' }] }, /منتهي/);
  const total = 90000 - 9000 + 3000;
  assert.equal(p.qty(d.id), 360);
  const got = p.ok('products.get', { id: d.id });
  assert.equal(got.batches[0].box_cost, total / 12);
  assert.equal(got.product.box_price, 12000);
  const owed = () => p.ok('parties.statement', { id: s, kind: 'supplier' }).party.balance;
  assert.equal(owed(), 5000 + total - 20000);
  p.ok('supplier.return', { key: 'r1', supplierId: s, items: [{ batchId: got.batches[0].id, qty: 30 }], amount: 5000, account: null });
  assert.equal(owed(), total - 20000);
  assert.equal(p.ok('reports.summary', { from: '2026-12-16', to: '2026-12-16' }).stockLoss, total / 12 - 5000);
  p.no('purchases.cancel', { id: a.id }, /لا يمكن إلغاؤها/);
  const b = p.ok('purchases.create', { ...inv, key: 'p4', invoiceNo: '79' });
  p.ok('purchases.cancel', { id: b.id });
  assert.equal(owed(), total - 20000);
  assert.equal(p.qty(d.id), 330);
  audit(p);
});

test('stocktake, write-off and shift closing show what is missing', () => {
  const p = pharmacy();
  const d = p.product();
  p.stock(d.id, 300);
  p.ok('shift.open', { opening: 10000 });
  const [b] = p.ok('stock.list', { filter: 'all' });
  p.no('stock.count', { batchId: b.id, expected: 299, counted: 290 }, /تغيرت الكمية/);
  p.ok('stock.count', { batchId: b.id, expected: 300, counted: 270 });
  p.ok('stock.writeOff', { batchId: b.id, qty: 30, type: 'damage' });
  p.no('stock.writeOff', { batchId: b.id, qty: 1000, type: 'damage' }, /غير كافية/);
  assert.equal(p.ok('reports.summary', { from: '2026-12-16', to: '2026-12-16' }).stockLoss, 12000);
  const c = p.ok('shift.close', { counted: 9000, toSafe: 8000 });
  assert.equal(c.difference, -1000);
  assert.equal(p.drawer(), 1000);
  p.ok('shift.open', { opening: 1000 });
  assert.equal(p.ok('cash.overview', { from: '2026-12-16', to: '2026-12-16' }).balances.safe, 8000);
  audit(p);
});

test('packaging can be corrected only until the first sale; barcodes belong to one product', () => {
  const p = pharmacy();
  const d = p.product({ barcodes: ['06221155012345'] });
  p.stock(d.id, 60);
  const form = { id: d.id, name: d.name, strips: 2, pills: 10, boxPrice: 9000, minBoxes: 0, controlled: false, barcodes: ['6221155012345'] };
  p.ok('products.save', form);
  assert.equal(p.qty(d.id), 40, 'still two boxes');
  assert.equal(p.ok('products.scan', { raw: '0106221155012345' + '17280630' }).product.id, d.id);
  p.no('products.save', { ...form, id: undefined, name: 'Other' }, /صنف آخر/);
  p.ok('shift.open', { opening: 0 });
  p.ok('sales.create', p.sell([{ productId: d.id, unit: 'pill', qty: 1 }]));
  p.no('products.save', { ...form, pills: 12 }, /لا يمكن تغيير/);
  p.no('products.archive', { id: d.id, archived: true }, /يوجد رصيد/);
  audit(p);
});

test('controlled medicine needs the patient and the doctor', () => {
  const p = pharmacy();
  const d = p.product({ controlled: true });
  p.stock(d.id, 30);
  p.ok('shift.open', { opening: 0 });
  p.no('sales.create', p.sell([{ productId: d.id, unit: 'box', qty: 1 }]), /جدول/);
  p.ok('sales.create', p.sell([{ productId: d.id, unit: 'box', qty: 1 }], { patient: 'علي', doctor: 'د. حسن' }));
  assert.equal(p.ok('reports.controlled', { from: '2026-12-16', to: '2026-12-16' }).length, 1);
});

test('a cashier can sell and nothing else', () => {
  const p = pharmacy();
  const d = p.product();
  p.stock(d.id, 300);
  p.ok('users.save', { name: 'بائع', role: 'cashier', perms: ROLES.cashier.perms, password: '0000', active: true });
  p.ok('shift.open', { opening: 0 });
  const owners = p.ok('sales.create', p.sell([{ productId: d.id, unit: 'box', qty: 1 }]));
  p.ok('auth.logout');
  p.no('products.search', {}, /سجل الدخول/);
  p.no('auth.login', { id: 2, password: 'x' }, /غير صحيحة/);
  p.ok('auth.login', { id: 2, password: '0000' });
  p.ok('sales.create', p.sell([{ productId: d.id, unit: 'box', qty: 1 }]));
  p.no('sales.create', p.sell([{ productId: d.id, unit: 'box', qty: 1 }], { discount: { type: 'percent', value: 5 } }), /صلاحية/);
  p.no('sales.get', { id: owners.id }, /مستخدم آخر/);
  assert.equal(p.ok('sales.list', { from: '2026-12-16', to: '2026-12-16' }).length, 1);
  const got = p.ok('products.get', { id: d.id });
  assert.deepEqual([got.batches[0].box_cost, got.lastCost], [0, null], 'cost is hidden');
  assert.equal(p.ok('shift.current').expected, null);
  assert.equal(p.ok('home.summary').profit, null);
  const denied: Record<string, Any> = {
    'products.save': {}, 'stock.list': { filter: 'all' }, 'stock.opening': {}, 'stock.count': {}, 'stock.writeOff': {}, 'stock.editBatch': {}, 'products.history': { id: d.id },
    'products.archive': { id: d.id }, 'products.makeBarcode': { id: d.id },
    'purchases.create': {}, 'purchases.list': {}, 'purchases.get': { id: 1 }, 'purchases.cancel': { id: 1 }, 'supplier.return': {}, 'parties.search': { kind: 'supplier' }, 'parties.statement': { kind: 'customer', id: 1 }, 'parties.pay': { kind: 'customer' },
    'parties.archive': { kind: 'customer' }, 'sales.return': {}, 'cash.overview': {}, 'cash.move': {}, 'shift.list': {}, 'users.list': {}, 'users.save': {}, 'settings.save': {}, 'audit.list': {},
    'reports.summary': {}, 'reports.products': {}, 'reports.slow': {}, 'reports.capital': {}, 'reports.stockLoss': {}, 'reports.controlled': {},
  };
  for (const [name, input] of Object.entries(denied)) p.no(name, input, /صلاحية/);
});

test('a manager gets a discount limit; the last owner is protected; the recovery code works once', () => {
  const p = pharmacy();
  const d = p.product();
  p.stock(d.id, 300);
  p.no('users.save', { id: 1, name: 'أحمد', role: 'cashier', perms: [], active: true }, /مالك واحد/);
  p.ok('users.save', { name: 'مدير', role: 'manager', perms: ['sell', 'discount', 'admin'], password: '0000', active: true });
  p.ok('shift.open', { opening: 0 });
  p.ok('auth.login', { id: 2, password: '0000' });
  p.no('users.save', { id: 1, name: 'أحمد', role: 'owner', perms: [], password: 'hack', active: true }, /صاحب الصيدلية فقط/);
  p.no('users.save', { name: 'x', role: 'owner', perms: [], password: 'hack', active: true }, /صاحب الصيدلية فقط/);
  p.ok('auth.login', { id: 1, password: '1234' });
  p.ok('users.save', { id: 2, name: 'مدير', role: 'manager', perms: ['sell', 'discount'], active: true });
  p.ok('auth.login', { id: 2, password: '0000' });
  p.no('sales.create', p.sell([{ productId: d.id, unit: 'box', qty: 1 }], { discount: { type: 'percent', value: 11 } }), /أقصى خصم/);
  p.ok('auth.logout');
  const next = p.ok('auth.recover', { code: p.setup.recovery.toLowerCase(), password: '9999' });
  assert.notEqual(next.recovery, p.setup.recovery);
  p.no('auth.recover', { code: p.setup.recovery, password: '9999' }, /غير صحيح/);
  p.ok('auth.login', { id: 1, password: '9999' });
});

test('shortages: below the limit, sold out, written by hand, cleared by buying', () => {
  const p = pharmacy();
  const low = p.product({ minBoxes: 3 });
  const out = p.product();
  p.stock(low.id, 60);
  p.stock(out.id, 30);
  p.ok('shift.open', { opening: 0 });
  p.ok('sales.create', p.sell([{ productId: out.id, unit: 'box', qty: 1 }]));
  p.ok('shortages.add', { name: 'دواء غير مسجل' });
  const l = p.ok('shortages.list');
  assert.deepEqual(l.products.map((x: Any) => [x.id, x.suggest]), [[low.id, 4], [out.id, 1]]);
  assert.equal(l.notes.length, 1);
  p.ok('shortages.mark', { productId: low.id, status: 'ordered' });
  assert.equal(p.ok('shortages.list').products.at(-1).status, 'ordered');
  p.ok('purchases.create', { key: 'a', supplierId: null, date: '2026-12-16', items: [{ productId: low.id, boxes: 5, bonus: 0, boxPrice: 9000, pct: 20, expiry: null }], discount: 0, extra: 0, paid: 36000, account: 'safe' });
  assert.deepEqual(p.ok('shortages.list').products.map((x: Any) => x.id), [out.id]);
});

test('a computer clock that jumped back is noticed', () => {
  const p = pharmacy();
  p.stock(p.product().id, 30);
  assert.equal(p.ok('home.summary').clockBehind, false);
  p.clock.now = new Date(2009, 0, 1);
  assert.equal(p.ok('home.summary').clockBehind, true);
});

test('a thousand random operations never break the books', () => {
  const p = pharmacy();
  let seed = 20261216;
  const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
  const packs = [[3, 10], [1, 1], [2, 7], [5, 1], [1, 30]];
  const ds = packs.map(([strips, pills], i) => p.product({ strips, pills, boxPrice: 1234 + i * 777 }));
  ds.forEach((d, i) => { p.stock(d.id, 200, '2027-03-31', 777 + i); p.stock(d.id, 201, '2028-03-31', 801 + i); });
  const customers = [1, 2].map((i) => p.ok('parties.save', { kind: 'customer', name: `c${i}`, phone: `010${i}` }));
  const supplier = p.ok('parties.save', { kind: 'supplier', name: 's' });
  p.ok('shift.open', { opening: 1000000 });
  let done = 0;
  const attempt = (name: string, input: unknown) => { const r = p.api.call(name, input); if (r.ok) done++; return r.ok ? (r.data as Any) : null; };
  for (let n = 0; n < 1000; n++) {
    const d = ds[rnd(ds.length)];
    const kind = rnd(10);
    if (kind < 5) {
      const lines = Array.from({ length: 1 + rnd(3) }, () => ({ productId: ds[rnd(ds.length)].id, unit: ['box', 'strip', 'pill'][rnd(3)], qty: 1 + rnd(4) }));
      const discount = rnd(2) ? { type: 'percent', value: rnd(30) } : { type: 'amount', value: rnd(200) };
      const q = attempt('sales.quote', { lines, discount });
      if (!q) continue;
      const method = ['cash', 'bank', 'credit', 'delivery'][rnd(4)];
      const fee = method === 'delivery' ? rnd(3000) : 0;
      attempt('sales.create', { key: `r${n}`, lines, discount, method, expectedTotal: q.total + fee, paidCash: rnd(q.total + 1), customerId: customers[rnd(2)], delivery: { name: 'x', phone: '0100', address: 'y', fee } });
    } else if (kind < 8) {
      const count = p.db.prepare('SELECT MAX(id) FROM sales').pluck().get() as number;
      if (!count) continue;
      const saleId = 1 + rnd(count);
      if (kind === 7) { attempt(rnd(3) ? 'delivery.settle' : 'delivery.cancel', { saleId, method: ['cash', 'bank', 'credit'][rnd(3)] }); continue; }
      const items = p.ok('sales.get', { id: saleId }).items;
      attempt('sales.return', { saleId, parts: items.map((it: Any) => ({ saleItemId: it.id, qty: 1 + rnd(it.qty), restock: !!rnd(4) })), method: ['cash', 'bank', 'credit'][rnd(3)] });
    } else if (kind === 8) {
      attempt('purchases.create', { key: `r${n}`, supplierId: supplier, date: '2026-12-16', items: [{ productId: d.id, boxes: 1 + rnd(5), bonus: rnd(2), boxPrice: 1000 + rnd(3000), pct: rnd(40) + 0.5, expiry: '2029-01-31' }], discount: rnd(500), extra: rnd(100), paid: 0, account: 'safe' });
    } else {
      const b = p.db.prepare('SELECT id, qty FROM batches ORDER BY id LIMIT 1 OFFSET ?').get(rnd(8)) as Any;
      if (b) attempt('stock.count', { batchId: b.id, expected: b.qty, counted: rnd(150) });
    }
    if (n % 50 === 0) audit(p);
  }
  assert.ok(done > 600, `${done} operations succeeded`);
  assert.deepEqual(p.errors, [], 'nothing failed unexpectedly');
  audit(p);
  const s = p.ok('reports.summary', { from: '2026-12-16', to: '2026-12-16' });
  const products = p.ok('reports.products', { from: '2026-12-16', to: '2026-12-16' });
  assert.equal(products.reduce((a: number, r: Any) => a + r.revenue, 0), s.revenue - s.fees, 'two reports, one answer');
  assert.equal(products.reduce((a: number, r: Any) => a + r.profit, 0), s.gross - s.fees);
  // Profit explains the growth of the capital (less the money and goods put in), to within the rounding of fractional costs.
  const goodsIn = p.db.prepare("SELECT SUM(cost) FROM movements WHERE type = 'opening'").pluck().get() as number;
  const c = p.ok('reports.capital');
  assert.ok(Math.abs(c.capital - (1000000 + goodsIn + s.net)) < 1500, `${c.capital} vs ${1000000 + goodsIn + s.net}`);
});

test('an uncollected delivery stays on the delivery page however old it is', () => {
  const p = pharmacy();
  const a = p.product();
  p.stock(a.id, 300);
  p.ok('shift.open', { opening: 0 });
  const { id } = p.ok('sales.create', p.sell([{ productId: a.id, unit: 'box', qty: 1 }], { method: 'delivery', delivery: { name: 'منى', phone: '01012345678', address: 'طنطا', driver: '', fee: 0 } }));
  const later = { from: '2027-03-01', to: '2027-03-07' };
  assert.deepEqual(p.ok('sales.list', { ...later, delivery: true }).map((s: Any) => s.id), [id]);
  assert.deepEqual(p.ok('sales.list', later), []);
  p.ok('delivery.settle', { saleId: id, method: 'cash' });
  assert.deepEqual(p.ok('sales.list', { ...later, delivery: true }), []);
});
