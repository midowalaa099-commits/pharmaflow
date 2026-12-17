import { Plus, Trash2 } from 'lucide-react';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { PurchaseItemInput } from '../main/accounts';
import type { ProductRow } from '../main/catalog';
import type { Account } from '../shared/access';
import { egp } from '../shared/units';
import { api, dateText, monthStart, newKey, problem, toast, today, useAction, useApi, useCan, useDraft, useSession } from './lib';
import { Button, Check, cx, DateInput, Empty, Expiry, ExpiryInput, Field, isDigits, Modal, Money, MoneyInput, NumberInput, PageHead, Picker, Select, StockView, Table, Tag, Text } from './kit';
import { ACCOUNT_OPTIONS, PartyForm } from './parties';
import { ProductForm } from './products';
import { Range } from './sales';
import { useScan } from './scan';

interface Row { id: string; productId: number; name: string; boxes: number | null; bonus: number | null; boxPrice: number | null; pct: number | null; cost: number | null; byCost: boolean; expiry: string | null; noExpiry: boolean; lot: string }
interface Draft { key: string; supplier: string; invoiceNo: string; date: string; rows: Row[]; discount: number | null; extra: number | null; paid: number | null; account: Account }
const empty = (): Draft => ({ key: newKey(), supplier: '', invoiceNo: '', date: today(), rows: [], discount: null, extra: null, paid: null, account: 'safe' });
const costOf = (r: Row) => (r.byCost ? r.cost : r.boxPrice === null || r.pct === null ? null : Math.round((r.boxPrice * (100 - r.pct)) / 100));
// The same arithmetic the server uses to store the line.
const lineTotal = (r: Row) => (r.boxes === null || r.boxPrice === null ? 0 : r.byCost ? r.boxes * (r.cost ?? 0) : Math.round((r.boxes * r.boxPrice * (100 - (r.pct ?? 0))) / 100));

export function Purchases() {
  const { arg } = useSession();
  const [adding, setAdding] = useState(arg === 'new');
  const [q, setQ] = useState('');
  const [range, setRange] = useState([monthStart(), today()]);
  const [open, setOpen] = useState<number | null>(null);
  const { data, error } = useApi('purchases.list', adding ? null : { from: range[0], to: range[1], q }, q ? 150 : 0);
  if (adding) return <NewPurchase onClose={() => setAdding(false)} />;
  return <><PageHead title="المشتريات"><Button kind="main" onClick={() => setAdding(true)}><Plus />فاتورة شراء</Button></PageHead>
    <div className="toolbar"><Text aria-label="بحث" className="input search" value={q} onValue={setQ} placeholder="اسم المورد أو رقم الفاتورة" /><Range from={range[0]} to={range[1]} onRange={(a, b) => setRange([a, b])} /></div>
    <Table rows={data} error={error} onRow={(p) => setOpen(p.id)} empty={<Empty title="لا توجد فواتير شراء في هذه الفترة">سجل فاتورة المورد لتزيد الكميات ويُحسب حسابه تلقائيًا.</Empty>} columns={[
      { head: 'التاريخ', cell: (p) => dateText(p.date) }, { head: 'المورد', grow: true, cell: (p) => p.supplier ?? 'شراء نقدي بدون مورد' }, { head: 'رقم الفاتورة', cell: (p) => <span className="num">{p.invoice_no}</span> }, { head: 'الأصناف', num: true, cell: (p) => p.items },
      { head: 'الحالة', cell: (p) => p.cancelled_at ? <Tag kind="bad">ملغاة</Tag> : p.paid < p.total ? <Tag kind="warn">متبقي {egp(p.total - p.paid)}</Tag> : <Tag kind="good">مدفوعة</Tag> }, { head: 'الإجمالي', num: true, cell: (p) => <Money v={p.total} /> }]} />
    {open !== null && <PurchaseCard id={open} onClose={() => setOpen(null)} />}</>;
}

function PurchaseCard({ id, onClose }: { id: number; onClose(): void }) {
  const { data } = useApi('purchases.get', { id });
  const [ask, setAsk] = useState(false);
  const [run, busy] = useAction();
  if (!data) return null;
  const { purchase: p, items } = data;
  return <Modal size="l" title={`فاتورة شراء ${p.invoice_no ?? p.id}`} onClose={onClose} footer={!p.cancelled_at && (ask ? <><Button kind="danger" disabled={busy} onClick={async () => { await run(() => api['purchases.cancel']({ id }), 'تم إلغاء الفاتورة'); setAsk(false); }}>نعم، ألغِ الفاتورة وكمياتها</Button><Button onClick={() => setAsk(false)}>لا</Button></> : <Button kind="quiet" onClick={() => setAsk(true)}>إلغاء الفاتورة</Button>)}>
    <dl className="facts"><div><dt>المورد</dt><dd>{p.supplier ?? 'بدون مورد'}</dd></div><div><dt>التاريخ</dt><dd>{dateText(p.date)}</dd></div><div><dt>سجلها</dt><dd>{p.user}</dd></div>{p.cancelled_at && <div><dt>الحالة</dt><dd><Tag kind="bad">ملغاة</Tag></dd></div>}</dl>
    <Table rows={items} empty={null} columns={[{ head: 'الصنف', grow: true, cell: (i) => <span dir="auto">{i.name}</span> }, { head: 'علب', num: true, cell: (i) => i.boxes }, { head: 'بونص', num: true, cell: (i) => i.bonus || '' }, { head: 'الصلاحية', cell: (i) => <Expiry date={i.expiry} /> }, { head: 'سعر الجمهور', num: true, cell: (i) => <Money v={i.box_price} /> }, { head: 'الإجمالي', num: true, cell: (i) => <Money v={i.total} /> }]} />
    <div className="sums">{!!p.discount && <div className="sum"><span>خصم الفاتورة</span><Money v={-p.discount} /></div>}{!!p.extra && <div className="sum"><span>ضريبة ومصاريف</span><Money v={p.extra} /></div>}<div className="total"><span>الإجمالي</span><Money v={p.total} /></div><div className="sum"><span>المدفوع عند الاستلام</span><Money v={p.paid} /></div></div></Modal>;
}

function NewPurchase({ onClose }: { onClose(): void }) {
  const can = useCan();
  const [d, setD, ready] = useDraft<Draft>('purchase', empty());
  const put = (c: Partial<Draft>) => setD((o) => ({ ...o, ...c }));
  const [q, setQ] = useState('');
  const [add, setAdd] = useState<{ barcode?: string; name?: string } | null>(null);
  const [supplierForm, setSupplierForm] = useState(false);
  const search = useRef<HTMLInputElement>(null);
  const [run, busy] = useAction();
  const { data: found } = useApi('products.search', q.trim() ? { q, limit: 30 } : null, 80);
  const { data: suppliers } = useApi('parties.search', { kind: 'supplier' });
  const { data: set } = useApi('settings.get', {});

  const addRow = (p: Pick<ProductRow, 'id' | 'name' | 'box_price'>, expiry: string | null = null, lot = '') => {
    const row: Row = { id: newKey(), productId: p.id, name: p.name, boxes: null, bonus: null, boxPrice: p.box_price, pct: Number(set?.purchase_discount ?? 20), cost: null, byCost: false, expiry, noExpiry: false, lot };
    // At once, not on a timer: on a slow computer a late jump would land the next number in the wrong field.
    flushSync(() => setD((o) => ({ ...o, rows: [...o.rows, row] })));
    document.getElementById(`boxes-${row.id}`)?.focus();
  };
  const scanned = async (raw: string) => {
    try {
      const { scan, product } = await api['products.scan']({ raw });
      if (product) addRow(product, scan.expiry, scan.lot ?? ''); else if (can('products')) setAdd({ barcode: scan.code }); else toast('هذا الباركود غير مسجل', true);
      setQ('');
    } catch (e) { problem(e); }
  };
  useScan(add || supplierForm ? () => {} : scanned);
  const edit = (id: string, c: Partial<Row>) => setD((o) => ({ ...o, rows: o.rows.map((r) => (r.id === id ? { ...r, ...c } : r)) }));

  const subtotal = d.rows.reduce((a, r) => a + lineTotal(r), 0);
  const total = subtotal - (d.discount ?? 0) + (d.extra ?? 0);
  const paid = d.supplier ? d.paid ?? 0 : total;
  const bad = d.rows.find((r) => (r.boxes ?? 0) + (r.bonus ?? 0) <= 0 || !r.boxPrice || costOf(r) === null || (!r.noExpiry && !r.expiry));
  const blocker = !d.rows.length ? 'أضف أول صنف' : bad ? `أكمل بيانات ${bad.name}` : total < 0 || (d.discount ?? 0) > subtotal ? 'الخصم أكبر من الفاتورة' : paid > total ? 'المدفوع أكبر من الإجمالي' : null;
  const save = () => {
    if (document.querySelector('.purchase .invalid')) return toast('صحح القيمة المكتوبة بالأحمر أولًا', true);
    run(async () => {
      const items: PurchaseItemInput[] = d.rows.map((r) => ({ productId: r.productId, boxes: r.boxes ?? 0, bonus: r.bonus ?? 0, boxPrice: r.boxPrice!, expiry: r.noExpiry ? null : r.expiry, lot: r.lot, ...(r.byCost ? { cost: r.cost! } : { pct: r.pct! }) }));
      await api['purchases.create']({ key: d.key, supplierId: d.supplier ? Number(d.supplier) : null, invoiceNo: d.invoiceNo, date: d.date, items, discount: d.discount ?? 0, extra: d.extra ?? 0, paid, account: d.account });
      await api['drafts.set']({ key: 'purchase', value: null });
      onClose();
    }, 'تم حفظ الفاتورة وزيادة الكميات');
  };
  if (!ready) return null;
  return <div className="purchase"><PageHead title="فاتورة شراء جديدة"><Button kind="quiet" onClick={onClose}>رجوع، وتبقى الفاتورة محفوظة كمسودة</Button>{d.rows.length > 0 && <Button kind="quiet" onClick={() => setD(empty())}>مسح المسودة</Button>}</PageHead>
    <div className="panel grid four">
      <div className="field"><label className="field-label" htmlFor="supplier">المورد</label><div className="joined"><Select id="supplier" value={d.supplier} onValue={(supplier) => put({ supplier })} options={[['', 'شراء نقدي بدون مورد'], ...(suppliers ?? []).map((s) => [String(s.id), s.name] as [string, string])]} /><Button aria-label="مورد جديد" onClick={() => setSupplierForm(true)}><Plus /></Button></div></div>
      <Field label="رقم الفاتورة"><Text dir="ltr" value={d.invoiceNo} onValue={(invoiceNo) => put({ invoiceNo })} /></Field><Field label="تاريخ الفاتورة"><DateInput label="تاريخ الفاتورة" max={today()} value={d.date} onValue={(date) => put({ date })} /></Field></div>
    <Picker inputRef={search} autoFocus value={q} onValue={setQ} rows={found} placeholder="مرر العلبة على القارئ، أو اكتب اسم الصنف لإضافته" onPick={(p) => addRow(p)} onEnterText={(t) => { if (!isDigits(t)) return false; setQ(''); scanned(t); return true; }}
      render={(p) => <><span className="pick-name" dir="auto">{p.name}</span><StockView qty={p.stock} pack={p} /><Money v={p.box_price} /></>}>
      {found?.length === 0 && can('products') && <div className="picker-none">لا يوجد صنف بهذا الاسم. <Button onMouseDown={(e) => e.preventDefault()} onClick={() => { setAdd({ name: q }); setQ(''); }}><Plus />إضافة صنف جديد</Button></div>}</Picker>
    {!d.rows.length ? <Empty title="لم تُضف أصناف بعد">مرر كل علبة من الطلبية على القارئ. لو الكود مربع، تاريخ الصلاحية يُكتب وحده.</Empty> :
      <div className="table-wrap"><table className="entry"><thead><tr><th className="grow">الصنف</th><th>علب</th><th>بونص</th><th>الصلاحية</th><th>سعر الجمهور</th><th>خصم %</th><th>سعر الشراء</th><th className="end">الإجمالي</th><th /></tr></thead>
        <tbody>{d.rows.map((r) => { const cost = costOf(r); return <tr key={r.id}><td><span dir="auto">{r.name}</span>{r.boxPrice !== null && cost !== null && cost > r.boxPrice && <small className="sub neg">سعر الشراء أعلى من سعر البيع</small>}</td>
          <td><NumberInput id={`boxes-${r.id}`} aria-label="علب" className="short" value={r.boxes} onValue={(boxes) => edit(r.id, { boxes })} /></td><td><NumberInput aria-label="بونص" className="short" placeholder="0" value={r.bonus} onValue={(bonus) => edit(r.id, { bonus })} /></td>
          <td className="expiry-cell"><ExpiryInput aria-label="الصلاحية" className={cx('short', !r.noExpiry && !r.expiry && 'todo')} disabled={r.noExpiry} value={r.expiry} onValue={(expiry) => edit(r.id, { expiry })} /><Check label="بدون" checked={r.noExpiry} onValue={(noExpiry) => edit(r.id, { noExpiry })} /></td>
          <td><MoneyInput aria-label="سعر الجمهور" className="short" value={r.boxPrice} onValue={(boxPrice) => edit(r.id, { boxPrice })} /></td>
          <td><NumberInput whole={false} aria-label="خصم %" className="short" value={r.byCost ? (r.boxPrice && r.cost !== null ? Math.round((1 - r.cost / r.boxPrice) * 1000) / 10 : null) : r.pct} onValue={(pct) => edit(r.id, { pct, byCost: false })} /></td>
          <td><MoneyInput aria-label="سعر الشراء" className="short" value={cost} onValue={(v) => edit(r.id, { cost: v, byCost: true })} /></td><td className="end"><Money v={lineTotal(r)} /></td>
          <td><button type="button" className="icon-btn" aria-label={`حذف ${r.name}`} onClick={() => setD((o) => ({ ...o, rows: o.rows.filter((x) => x.id !== r.id) }))}><Trash2 /></button></td></tr>; })}</tbody></table></div>}
    <div className="panel purchase-foot"><div className="grid four"><Field label="خصم على الفاتورة كلها"><MoneyInput placeholder="0" value={d.discount} onValue={(discount) => put({ discount })} /></Field><Field label="ضريبة ومصاريف مضافة"><MoneyInput placeholder="0" value={d.extra} onValue={(extra) => put({ extra })} /></Field>
      <Field label="المدفوع الآن" hint={d.supplier ? `الباقي ${egp(Math.max(0, total - paid))} يُضاف لحساب المورد` : 'الشراء بدون مورد يُدفع كاملًا'}><MoneyInput placeholder="0" disabled={!d.supplier} value={d.supplier ? d.paid : total} onValue={(v) => put({ paid: v })} /></Field><Field label="مدفوع من"><Select value={d.account} onValue={(v) => put({ account: v as Account })} options={ACCOUNT_OPTIONS} /></Field></div>
      <div className="purchase-sum"><div className="total"><span>إجمالي الفاتورة</span><Money v={total} /></div><Button kind="main" className="tall" disabled={!!blocker || busy} onClick={save}>{d.rows.length && blocker ? blocker : 'حفظ الفاتورة'}</Button></div></div>
    {add && <ProductForm barcode={add.barcode} name={add.name} onClose={() => setAdd(null)} onSaved={(p) => addRow(p)} />}
    {supplierForm && <PartyForm kind="supplier" onClose={() => setSupplierForm(false)} onSaved={(p) => put({ supplier: String(p.id) })} />}</div>;
}
