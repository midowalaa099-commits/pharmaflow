import { FileSpreadsheet, Plus, Printer } from 'lucide-react';
import { useState } from 'react';
import type { BatchRow } from '../main/catalog';
import { egp, expiryText, priceOf, qtyText } from '../shared/units';
import { api, dateText, newKey, problem, today, useAction, useApi, useCan, useSession } from './lib';
import { Button, Check, Empty, Expiry, ExpiryInput, Field, FormModal, isDigits, Money, MoneyInput, PageHead, QtyInput, Segments, Select, Table, Tag, Text } from './kit';
import { printSheet, saveSheet, type Sheet } from './print';
import { useScan } from './scan';

type View = 'count' | 'soon' | 'expired';
export function Stock() {
  const can = useCan();
  const { arg } = useSession();
  const [view, setView] = useState<View>((arg as View) || 'count');
  const [days, setDays] = useState('90');
  const [q, setQ] = useState('');
  const [productId, setProduct] = useState<number | undefined>();
  const [act, setAct] = useState<{ kind: 'count' | 'waste' | 'edit' | 'return'; batch: BatchRow } | null>(null);
  const { data, error } = useApi('stock.list', { filter: view === 'count' ? 'all' : view, q: productId ? '' : q, days: Number(days), productId }, q ? 150 : 0);
  const find = async (raw: string) => { try { const r = await api['products.scan']({ raw }); if (r.product) { setProduct(r.product.id); setQ(r.product.name); } else problem('هذا الباركود غير مسجل'); } catch (e) { problem(e); } };
  useScan(act ? () => {} : find);
  const value = data?.reduce((a, b) => a + priceOf(b.qty, b.box_cost, b), 0) ?? 0;
  const sheet = (): Sheet => ({ title: view === 'count' ? 'كشف جرد' : view === 'soon' ? 'أصناف قاربت على الانتهاء' : 'أصناف منتهية الصلاحية', sub: dateText(today()), head: ['الصنف', 'الرف', 'الصلاحية', 'المسجل', 'الفعلي'], rows: (data ?? []).map((b) => [b.product, b.shelf, expiryText(b.expiry), qtyText(b.qty, b), '']) });
  return <><PageHead title="الجرد والصلاحية"><Button disabled={!data?.length} onClick={() => printSheet(sheet()).catch(problem)}><Printer />طباعة الكشف</Button><Button disabled={!data?.length} onClick={() => saveSheet(sheet()).catch(problem)}><FileSpreadsheet />Excel</Button></PageHead>
    <div className="toolbar"><Segments label="العرض" value={view} onValue={setView} options={[['count', 'كل المخزون'], ['soon', 'قارب على الانتهاء'], ['expired', 'منتهي الصلاحية']]} />
      {view === 'soon' && <Select aria-label="المدة" value={days} onValue={setDays} options={[['30', 'خلال شهر'], ['60', 'خلال شهرين'], ['90', 'خلال 3 أشهر'], ['180', 'خلال 6 أشهر']]} />}
      <Text aria-label="بحث" className="input search" autoFocus value={q} onValue={(v) => { setProduct(undefined); setQ(v); }} onKeyDown={(e) => { if (e.key === 'Enter' && isDigits(q)) find(q); }} placeholder="مرر العلبة على القارئ أو اكتب الاسم" />
      {can('purchases') && !!data?.length && <span className="toolbar-sum">القيمة بسعر الشراء <Money v={value} /></span>}</div>
    <Table rows={data} error={error} empty={<Empty title={view === 'expired' ? 'لا توجد أصناف منتهية' : view === 'soon' ? 'لا توجد أصناف تنتهي في هذه المدة' : 'لا توجد كميات مسجلة'}>{view === 'count' && 'أضف الأصناف من شاشة الأصناف أو سجل فاتورة شراء.'}</Empty>} columns={[
      { head: 'الصنف', grow: true, cell: (b) => <span dir="auto">{b.product}</span> }, { head: 'الرف', cell: (b) => b.shelf }, { head: 'الصلاحية', cell: (b) => <button type="button" className="link" title="تعديل الصلاحية والسعر" onClick={() => setAct({ kind: 'edit', batch: b })}><Expiry date={b.expiry} /></button> },
      { head: 'الكمية', cell: (b) => qtyText(b.qty, b) }, { head: 'المورد', cell: (b) => b.supplier }, { head: 'سعر العلبة', num: true, cell: (b) => <Money v={b.box_price} /> },
      { head: '', cell: (b) => <span className="row-actions">{view === 'count' && <Button onClick={() => setAct({ kind: 'count', batch: b })}>جرد</Button>}{can('purchases') && view !== 'count' && <Button onClick={() => setAct({ kind: 'return', batch: b })}>مرتجع للمورد</Button>}<Button kind="quiet" onClick={() => setAct({ kind: 'waste', batch: b })}>إعدام</Button></span> },
    ]} />
    {act?.kind === 'count' && <Count batch={act.batch} onClose={() => setAct(null)} />}
    {act?.kind === 'waste' && <Waste batch={act.batch} onClose={() => setAct(null)} />}
    {act?.kind === 'edit' && <EditBatch batch={act.batch} onClose={() => setAct(null)} />}
    {act?.kind === 'return' && <SupplierReturn batch={act.batch} onClose={() => setAct(null)} />}</>;
}
type P = { batch: BatchRow; onClose(): void };
const Head = ({ b }: { b: BatchRow }) => <p><strong dir="auto">{b.product}</strong>، صلاحية <Expiry date={b.expiry} />، المسجل {qtyText(b.qty, b)}</p>;

function Count({ batch: b, onClose }: P) {
  const [n, setN] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const gap = n === null ? 0 : n - b.qty;
  return <FormModal title="جرد صنف" done="تم تسجيل الجرد" valid={n !== null} onClose={onClose} save={() => api['stock.count']({ batchId: b.id, expected: b.qty, counted: n!, note })}><Head b={b} />
    <Field label="الكمية الموجودة فعلًا على الرف"><QtyInput pack={b} value={n} onValue={setN} autoFocus /></Field>
    {n !== null && <p className={gap < 0 ? 'neg' : 'pos'}>{gap === 0 ? 'مطابق للمسجل' : `${gap < 0 ? 'عجز' : 'زيادة'} ${qtyText(Math.abs(gap), b)}، قيمتها ${egp(priceOf(Math.abs(gap), b.box_price, b))} بسعر البيع`}</p>}
    <Field label="ملاحظة"><Text value={note} onValue={setNote} placeholder="اختياري" /></Field></FormModal>;
}
function Waste({ batch: b, onClose }: P) {
  const expired = !!b.expiry && b.expiry < today();
  const [n, setN] = useState<number | null>(expired ? b.qty : null);
  const [note, setNote] = useState('');
  return <FormModal title="إعدام كمية" label="إعدام" kind="danger" done="تم خصم الكمية" valid={!!n && n <= b.qty} onClose={onClose} save={() => api['stock.writeOff']({ batchId: b.id, qty: n!, type: expired ? 'expired' : 'damage', note })}><Head b={b} />
    <Field label="الكمية التالفة"><QtyInput pack={b} value={n} onValue={setN} autoFocus /></Field><Field label="السبب"><Text value={note} onValue={setNote} placeholder="اختياري" /></Field><p className="note">تُخصم من المخزون وتظهر قيمتها كخسارة في التقارير.</p></FormModal>;
}
function EditBatch({ batch: b, onClose }: P) {
  const can = useCan();
  const [expiry, setExpiry] = useState(b.expiry);
  const [none, setNone] = useState(b.expiry === null);
  const [lot, setLot] = useState(b.lot ?? '');
  const [price, setPrice] = useState<number | null>(b.box_price);
  return <FormModal title="تصحيح بيانات الكمية" done="تم الحفظ" valid={(none || !!expiry) && !!price} onClose={onClose} save={() => api['stock.editBatch']({ batchId: b.id, expiry: none ? null : expiry, lot, boxPrice: price! })}><Head b={b} />
    <div className="grid"><Field label="تاريخ الصلاحية"><ExpiryInput value={expiry} onValue={setExpiry} disabled={none} /></Field><Check label="بدون تاريخ صلاحية" checked={none} onValue={setNone} /><Field label="سعر بيع العلبة"><MoneyInput value={price} onValue={setPrice} disabled={!can('products')} /></Field><Field label="رقم التشغيلة"><Text dir="ltr" value={lot} onValue={setLot} /></Field></div></FormModal>;
}
function SupplierReturn({ batch: b, onClose }: P) {
  const { data: suppliers } = useApi('parties.search', { kind: 'supplier' });
  const [supplier, setSupplier] = useState(b.supplier_id ? String(b.supplier_id) : '');
  const [n, setN] = useState<number | null>(b.qty);
  const [amount, setAmount] = useState<number | null | undefined>(undefined);
  const [cash, setCash] = useState<'debt' | 'drawer'>('debt');
  const [key] = useState(newKey);
  const value = amount === undefined ? priceOf(n ?? 0, b.box_cost, b) : amount;
  return <FormModal title="مرتجع للمورد" label="تسجيل المرتجع" done="تم تسجيل المرتجع" valid={!!supplier && !!n && n <= b.qty && value !== null} onClose={onClose} save={() => api['supplier.return']({ key, supplierId: Number(supplier), items: [{ batchId: b.id, qty: n! }], amount: value!, account: cash === 'debt' ? null : 'drawer' })}><Head b={b} />
    <div className="grid"><Field label="المورد"><Select value={supplier} onValue={setSupplier} options={[['', 'اختر المورد'], ...(suppliers ?? []).map((s) => [String(s.id), s.name] as [string, string])]} /></Field><Field label="الكمية"><QtyInput pack={b} value={n} onValue={setN} /></Field>
      <Field label="قيمة المرتجع المتفق عليها" hint="القيمة المقترحة بسعر الشراء"><MoneyInput value={value} onValue={setAmount} /></Field><div className="field"><span className="field-label">المبلغ</span><Segments label="المبلغ" value={cash} onValue={setCash} options={[['debt', 'خصم من حساب المورد'], ['drawer', 'استلمته نقدًا']]} /></div></div></FormModal>;
}

export function Shortages() {
  const { data, error } = useApi('shortages.list', {});
  const [name, setName] = useState('');
  const [run, busy] = useAction();
  const { go } = useSession();
  const can = useCan();
  const sheet = (): Sheet => ({ title: 'كشف النواقص', sub: dateText(today()), head: ['الصنف', 'المتبقي', 'الكمية المقترحة (علبة)', 'ملاحظة'], rows: [...(data?.products ?? []).filter((p) => p.status !== 'ordered').map((p) => [p.name, qtyText(p.stock, p), p.suggest, p.note]), ...(data?.notes ?? []).map((n) => [n.name, '', '', n.note])] });
  return <><PageHead title="النواقص">{can('purchases') && <Button kind="main" onClick={() => go('purchases', 'new')}><Plus />فاتورة شراء</Button>}<Button disabled={!data} onClick={() => printSheet(sheet()).catch(problem)}><Printer />طباعة الكشف</Button><Button disabled={!data} onClick={() => saveSheet(sheet()).catch(problem)}><FileSpreadsheet />Excel</Button></PageHead>
    <form className="toolbar" onSubmit={async (e) => { e.preventDefault(); if (name.trim() && (await run(() => api['shortages.add']({ name }), 'تمت الإضافة'))) setName(''); }}><Text aria-label="اسم الصنف المطلوب" className="input search" value={name} onValue={setName} placeholder="اكتب أي دواء طلبه عميل وغير موجود" /><Button type="submit" disabled={busy || !name.trim()}><Plus />إضافة</Button></form>
    {!!data?.notes.length && <><h3>طلبات مكتوبة بخط اليد</h3><Table rows={data.notes} empty={null} columns={[{ head: 'الصنف', grow: true, cell: (n) => n.name }, { head: 'التاريخ', cell: (n) => dateText(n.at) }, { head: 'الحالة', cell: (n) => n.status === 'ordered' && <Tag kind="good">تم طلبه</Tag> },
      { head: '', cell: (n) => <span className="row-actions">{n.status === 'open' && <Button disabled={busy} onClick={() => run(() => api['shortages.mark']({ id: n.id, status: 'ordered' }))}>تم طلبه</Button>}<Button kind="quiet" disabled={busy} onClick={() => run(() => api['shortages.mark']({ id: n.id, status: 'remove' }))}>حذف</Button></span> }]} /></>}
    <h3>أصناف وصلت لحد الطلب أو نفدت</h3>
    <Table rows={data?.products} error={error} empty={<Empty title="لا توجد نواقص">حدد لكل صنف "نبهني عندما يتبقى" ليظهر هنا تلقائيًا.</Empty>} columns={[
      { head: 'الصنف', grow: true, cell: (p) => <span dir="auto">{p.name}</span> }, { head: 'المتبقي', cell: (p) => <span className={p.stock ? '' : 'neg'}>{p.stock ? qtyText(p.stock, p) : 'نفد'}</span> }, { head: 'بيع 30 يوم', cell: (p) => qtyText(p.sold, p) }, { head: 'المقترح شراؤه', cell: (p) => <strong>{p.suggest} علبة</strong> },
      { head: '', cell: (p) => p.status === 'ordered' ? <span className="row-actions"><Tag kind="good">تم طلبه</Tag><Button kind="quiet" disabled={busy} onClick={() => run(() => api['shortages.mark']({ productId: p.id, status: 'open' }))}>إلغاء</Button></span> : <Button disabled={busy} onClick={() => run(() => api['shortages.mark']({ productId: p.id, status: 'ordered' }))}>تم طلبه</Button> },
    ]} /></>;
}
