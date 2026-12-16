import { Barcode, Plus, Printer, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { MOVE_TYPES } from '../shared/access';
import type { ProductRow } from '../main/catalog';
import { parseScan } from '../shared/gs1';
import { egp, priceOf, qtyText, UNIT_NAME, unitsOf, unitSize } from '../shared/units';
import { api, changed, problem, toast, useAction, useApi, useCan, useSession, whenText } from './lib';
import { Button, Check, Empty, Expiry, ExpiryInput, Field, FormModal, Modal, Money, MoneyInput, NumberInput, PageHead, QtyInput, StockView, Suggest, Table, Tag, Text } from './kit';
import { printLabels } from './print';
import { useScan } from './scan';

const CATEGORIES = ['أدوية', 'مستحضرات تجميل', 'مستلزمات طبية', 'ألبان أطفال', 'مكملات غذائية', 'عناية شخصية'];

/** Adding a product asks for what is printed on the box, and the stock on the shelf in the same step. */
export function ProductForm({ id, barcode, name: startName = '', onClose, onSaved }: { id?: number; barcode?: string; name?: string; onClose(): void; onSaved?(p: ProductRow): void }) {
  const { data } = useApi('products.get', id ? { id } : null);
  if (id && !data) return null;
  return <ProductFields key={id ?? 'new'} data={data} barcode={barcode} startName={startName} onClose={onClose} onSaved={onSaved} />;
}

function ProductFields({ data, barcode, startName, onClose, onSaved }: { data?: Awaited<ReturnType<(typeof api)['products.get']>>; barcode?: string; startName: string; onClose(): void; onSaved?(p: ProductRow): void }) {
  const p = data?.product;
  const { data: lists } = useApi('products.lists', {});
  const { data: set } = useApi('settings.get', {});
  const [f, setF] = useState({
    name: p?.name ?? startName, nameAr: p?.name_ar ?? '', ingredient: p?.ingredient ?? '', category: p?.category ?? 'أدوية', shelf: p?.shelf ?? '',
    strips: (p?.strips ?? 1) as number | null, pills: (p?.pills ?? 1) as number | null, boxPrice: p?.box_price ?? null, minBoxes: (p?.min_boxes ?? 0) as number | null, controlled: !!p?.controlled,
  });
  const [codes, setCodes] = useState<string[]>(data?.barcodes ?? (barcode ? [barcode] : []));
  const [code, setCode] = useState('');
  const [qty, setQty] = useState<number | null>(null);
  const [expiry, setExpiry] = useState<string | null>(null);
  const [noExpiry, setNoExpiry] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const put = <K extends keyof typeof f>(k: K) => (v: (typeof f)[K]) => setF((o) => ({ ...o, [k]: v }));
  const addCode = (raw: string) => { const c = parseScan(raw).code; setCodes((o) => (o.includes(c) ? o : [...o, c])); setCode(''); };
  useScan((raw) => {
    addCode(raw);
    const s = parseScan(raw);
    if (s.expiry && !p) setExpiry(s.expiry);
  });
  const pack = { strips: f.strips ?? 1, pills: f.pills ?? 1 };
  const discount = pct ?? Number(set?.purchase_discount ?? 20);
  const opening = !p && !!qty;
  const valid = !!f.name.trim() && !!f.strips && !!f.pills && !!f.boxPrice && f.minBoxes !== null && (!opening || noExpiry || !!expiry);

  return <FormModal size="l" title={p ? 'تعديل صنف' : 'صنف جديد'} onClose={onClose} valid={valid} done="تم حفظ الصنف" save={async () => {
    let saved = await api['products.save']({ ...f, id: p?.id, strips: f.strips!, pills: f.pills!, boxPrice: f.boxPrice!, minBoxes: f.minBoxes!, barcodes: code.trim() ? [...codes, code.trim()] : codes });
    if (opening) {
      try {
        saved = await api['stock.opening']({ productId: saved.id, qty: qty!, expiry: noExpiry ? null : expiry, boxCost: Math.round((f.boxPrice! * (100 - discount)) / 100) });
      } catch (e) { toast(`تم حفظ الصنف بدون الكمية: ${(e as Error).message}`, true); }
    }
    onSaved?.(saved);
  }}>
    <div className="grid">
      <Field label="اسم الصنف كما هو على العلبة" wide><Text value={f.name} onValue={put('name')} required dir="auto" placeholder="Panadol Extra 500 mg 24 tab" /></Field>
      <Field label="الاسم بالعربي" hint="يساعد في البحث"><Text value={f.nameAr} onValue={put('nameAr')} placeholder="بنادول اكسترا" /></Field>
      <Field label="المادة الفعالة" hint="لاقتراح البدائل عند النقص"><Suggest value={f.ingredient} onValue={put('ingredient')} options={lists?.ingredients ?? []} dir="auto" placeholder="Paracetamol" /></Field>
      <div className="field wide"><span className="field-label">الباركود</span>
        <div className="codes">{codes.map((c) => <span key={c} className="code"><span className="num">{c}</span><button type="button" aria-label={`حذف ${c}`} onClick={() => setCodes(codes.filter((x) => x !== c))}>×</button></span>)}
          <Text aria-label="باركود" className="input num" dir="ltr" value={code} onValue={setCode} placeholder="مرر العلبة على القارئ" onKeyDown={(e) => { if (e.key === 'Enter' && code.trim()) { e.preventDefault(); addCode(code); } }} /></div>
      </div>
    </div>
    <fieldset><legend>محتوى العلبة والسعر</legend>
      <div className="grid four">
        <Field label="عدد الشرائط في العلبة"><NumberInput value={f.strips} onValue={put('strips')} disabled={data?.sold} /></Field>
        <Field label="عدد الأقراص في الشريط"><NumberInput value={f.pills} onValue={put('pills')} disabled={data?.sold} /></Field>
        <Field label="سعر العلبة للجمهور"><MoneyInput value={f.boxPrice} onValue={put('boxPrice')} /></Field>
        <div className="prices">{f.boxPrice !== null && unitsOf(pack).slice(1).map((u) => <div key={u}><span>سعر ال{UNIT_NAME[u]}</span><Money v={priceOf(unitSize(u, pack), f.boxPrice!, pack)} /></div>)}</div>
      </div>
      <p className="note">{data?.sold ? 'تم بيع هذا الصنف، لذلك عدد الشرائط والأقراص ثابت.' : 'زجاجة أو أنبوبة: اترك العددين 1. علبة أمبولات: اكتب عددها في الشرائط.'}</p>
    </fieldset>
    {!p && <fieldset><legend>الكمية الموجودة الآن (اختياري)</legend>
      <div className="grid four">
        <Field label="الكمية" wide><QtyInput pack={pack} value={qty} onValue={setQty} /></Field>
        <Field label="تاريخ الصلاحية"><ExpiryInput value={expiry} onValue={setExpiry} disabled={noExpiry} /></Field>
        <Field label="خصم الشراء %" hint={f.boxPrice ? `سعر الشراء ${egp(Math.round((f.boxPrice * (100 - discount)) / 100))}` : undefined}><NumberInput whole={false} value={discount} onValue={setPct} /></Field>
        <Check label="بدون تاريخ صلاحية" checked={noExpiry} onValue={setNoExpiry} />
      </div>
    </fieldset>}
    <div className="grid four">
      <Field label="التصنيف"><Suggest value={f.category} onValue={put('category')} options={[...new Set([...CATEGORIES, ...(lists?.categories ?? [])])]} /></Field>
      <Field label="مكان الرف"><Text value={f.shelf} onValue={put('shelf')} placeholder="أ 3" /></Field>
      <Field label="نبهني عندما يتبقى" hint="عدد العلب، 0 بدون تنبيه"><NumberInput value={f.minBoxes} onValue={put('minBoxes')} /></Field>
      <Check label="صنف جدول (يطلب اسم المريض والطبيب)" checked={f.controlled} onValue={put('controlled')} />
    </div>
  </FormModal>;
}

export function AddStock({ product, onClose }: { product: ProductRow; onClose(): void }) {
  const { data } = useApi('products.get', { id: product.id });
  const { data: set } = useApi('settings.get', {});
  const [qty, setQty] = useState<number | null>(null);
  const [expiry, setExpiry] = useState<string | null>(null);
  const [none, setNone] = useState(false);
  const [cost, setCost] = useState<number | null | undefined>(undefined);
  const boxCost = cost !== undefined ? cost : data && set ? Math.round(data.lastCost ?? (product.box_price * (100 - Number(set.purchase_discount))) / 100) : null;
  useScan((raw) => { const s = parseScan(raw); if (s.expiry) setExpiry(s.expiry); });
  return <FormModal title={`إضافة كمية: ${product.name}`} onClose={onClose} done="تمت إضافة الكمية" valid={!!qty && (none || !!expiry) && boxCost !== null}
    save={() => api['stock.opening']({ productId: product.id, qty: qty!, expiry: none ? null : expiry, boxCost: boxCost! })}>
    <p className="note">لتسجيل ما هو موجود على الرف فقط. البضاعة القادمة من مورد تُسجل من شاشة المشتريات.</p>
    <div className="grid">
      <Field label="الكمية"><QtyInput pack={product} value={qty} onValue={setQty} autoFocus /></Field>
      <Field label="تاريخ الصلاحية"><ExpiryInput value={expiry} onValue={setExpiry} disabled={none} /></Field>
      <Field label="سعر شراء العلبة"><MoneyInput value={boxCost} onValue={setCost} /></Field>
      <Check label="بدون تاريخ صلاحية" checked={none} onValue={setNone} />
    </div>
  </FormModal>;
}

function LabelDialog({ product, code, onClose }: { product: ProductRow; code: string; onClose(): void }) {
  const [n, setN] = useState<number | null>(1);
  return <FormModal size="s" title="طباعة باركود" label="طباعة" onClose={onClose} valid={!!n && n <= 500} save={() => printLabels({ name: product.name, price: product.box_price, code }, n!)}>
    <p>{product.name}</p><Field label="عدد الملصقات"><NumberInput value={n} onValue={setN} autoFocus /></Field>
  </FormModal>;
}

export function ProductCard({ id, onClose }: { id: number; onClose(): void }) {
  const can = useCan();
  const { data } = useApi('products.get', { id });
  const { data: alternatives } = useApi('products.alternatives', { id });
  const { data: history } = useApi('products.history', can('stock') ? { id } : null);
  const [edit, setEdit] = useState(false);
  const [add, setAdd] = useState(false);
  const [label, setLabel] = useState<string | null>(null);
  const [run, busy] = useAction();
  if (!data) return null;
  const p = data.product;
  return <Modal size="l" title={p.name} onClose={onClose} footer={<>
    {can('products') && !p.archived && <><Button kind="main" onClick={() => setEdit(true)}>تعديل</Button><Button onClick={() => setAdd(true)}>إضافة كمية</Button>
      <Button disabled={busy} onClick={() => run(async () => setLabel(data.barcodes.find((c) => /^\d{13}$/.test(c)) ?? (await api['products.makeBarcode']({ id }))))}><Printer />طباعة باركود</Button>
      <Button kind="quiet" disabled={busy} onClick={async () => { if (await run(() => api['products.archive']({ id, archived: true }), 'تم إيقاف الصنف')) onClose(); }}>إيقاف الصنف</Button></>}
    {can('products') && !!p.archived && <Button kind="main" disabled={busy} onClick={() => run(() => api['products.archive']({ id, archived: false }), 'تم تفعيل الصنف')}><RotateCcw />تفعيل الصنف</Button>}
    <Button kind="quiet" onClick={() => run(() => api['shortages.add']({ productId: id }), 'أُضيف لكشف النواقص')}>إضافة للنواقص</Button></>}>
    <dl className="facts">
      <div><dt>المتاح للبيع</dt><dd><StockView qty={p.stock} pack={p} /></dd></div>
      {unitsOf(p).map((u) => <div key={u}><dt>سعر ال{UNIT_NAME[u]}</dt><dd><Money v={priceOf(unitSize(u, p), p.box_price, p)} /></dd></div>)}
      <div><dt>الرف</dt><dd>{p.shelf ?? 'غير محدد'}</dd></div>
      <div><dt>المادة الفعالة</dt><dd dir="auto">{p.ingredient ?? 'غير محددة'}</dd></div>
      <div><dt>الباركود</dt><dd className="num">{data.barcodes.join('، ') || 'لا يوجد'}</dd></div>
    </dl>
    <h3>الكميات حسب الصلاحية</h3>
    <Table rows={data.batches} empty={<Empty title="لا توجد كمية" />} columns={[
      { head: 'الصلاحية', cell: (b) => <Expiry date={b.expiry} /> }, { head: 'الكمية', cell: (b) => qtyText(b.qty, p), grow: true }, { head: 'التشغيلة', cell: (b) => <span className="num">{b.lot}</span> },
      { head: 'سعر البيع', num: true, cell: (b) => <Money v={b.box_price} /> },
      ...(can('purchases') ? [{ head: 'سعر الشراء', num: true, cell: (b: { box_cost: number }) => <Money v={Math.round(b.box_cost)} /> }] : []),
    ]} />
    {!!alternatives?.length && <><h3>بدائل بنفس المادة الفعالة</h3>
      <Table rows={alternatives} empty={null} columns={[{ head: 'الصنف', grow: true, cell: (a) => a.name }, { head: 'المتاح', cell: (a) => <StockView qty={a.stock} pack={a} /> }, { head: 'السعر', num: true, cell: (a) => <Money v={a.box_price} /> }]} /></>}
    {!!history?.length && <><h3>حركة الصنف</h3>
      <Table rows={history} empty={null} columns={[
        { head: 'الوقت', cell: (m) => whenText(m.at) }, { head: 'الحركة', cell: (m) => <>{MOVE_TYPES[m.type]}{m.ref_id && m.type === 'sale' && <span className="num"> {m.ref_id}</span>}</> },
        { head: 'الكمية', cell: (m) => <span className={m.qty < 0 ? 'neg' : 'pos'}>{m.qty < 0 ? 'خرج ' : 'دخل '}{qtyText(Math.abs(m.qty), p)}</span> }, { head: 'الرصيد بعدها', cell: (m) => qtyText(m.total, p) },
        { head: 'المستخدم', cell: (m) => m.user }, { head: 'ملاحظة', grow: true, cell: (m) => m.note },
      ]} /></>}
    {edit && <ProductForm id={id} onClose={() => setEdit(false)} />}
    {add && <AddStock product={p} onClose={() => setAdd(false)} />}
    {label && <LabelDialog product={p} code={label} onClose={() => setLabel(null)} />}
  </Modal>;
}

export function Products() {
  const can = useCan();
  const { arg } = useSession();
  const [q, setQ] = useState('');
  const [archived, setArchived] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [form, setForm] = useState<{ barcode?: string } | null>(arg === 'new' ? {} : null);
  const [add, setAdd] = useState<ProductRow | null>(null);
  const { data, error } = useApi('products.search', { q, archived, limit: 300 }, q ? 150 : 0);
  // Scanning every box on the shelf is the fastest way to fill the system on the first day.
  useScan(async (raw) => {
    try {
      const r = await api['products.scan']({ raw });
      if (r.product) { if (can('products')) setAdd(r.product); else setOpen(r.product.id); } else if (can('products')) setForm({ barcode: r.scan.code }); else toast('هذا الباركود غير مسجل', true);
    } catch (e) { problem(e); }
  });
  return <>
    <PageHead title="الأصناف">{can('products') && <Button kind="main" onClick={() => setForm({})}><Plus />صنف جديد</Button>}</PageHead>
    <div className="toolbar"><Text aria-label="بحث" className="input search" autoFocus value={q} onValue={setQ} placeholder="ابحث بالاسم أو المادة الفعالة" /><Check label="الأصناف الموقوفة" checked={archived} onValue={setArchived} />
      {can('products') && <span className="scan-hint"><Barcode />مرر أي علبة على القارئ لإضافتها أو زيادة كميتها</span>}</div>
    <Table rows={data} error={error} onRow={(p) => setOpen(p.id)} empty={q ? <Empty title="لا يوجد صنف بهذا الاسم">جرّب جزءًا من الاسم أو المادة الفعالة.</Empty> : <Empty title="لم تُسجل أصناف بعد">مرر أول علبة على القارئ، أو اضغط صنف جديد.</Empty>} columns={[
      { head: 'الصنف', grow: true, cell: (p) => <><span dir="auto">{p.name}</span>{!!p.controlled && <> <Tag kind="warn">جدول</Tag></>}{p.name_ar && <small className="sub">{p.name_ar}</small>}</> },
      { head: 'المتاح', cell: (p) => <StockView qty={p.stock} pack={p} /> }, { head: 'أقرب صلاحية', cell: (p) => p.stock > 0 && <Expiry date={p.next_expiry} /> }, { head: 'الرف', cell: (p) => p.shelf },
      { head: 'سعر العلبة', num: true, cell: (p) => <Money v={p.box_price} /> },
    ]} />
    {open !== null && <ProductCard id={open} onClose={() => setOpen(null)} />}
    {form && <ProductForm barcode={form.barcode} onClose={() => setForm(null)} onSaved={changed} />}
    {add && <AddStock key={add.id} product={add} onClose={() => setAdd(null)} />}
  </>;
}
