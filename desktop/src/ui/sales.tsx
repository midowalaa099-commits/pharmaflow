import { Bike, Printer, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { qtyText } from '../shared/units';
import { api, daysAgo, problem, today, useAction, useApi, useCan, useSession, whenText } from './lib';
import { Button, Check, Empty, Expiry, Field, FormModal, Modal, Money, PageHead, QtyInput, Segments, Table, Tag, Text } from './kit';
import { printReceipt } from './print';

export function Range({ from, to, onRange }: { from: string; to: string; onRange(from: string, to: string): void }) {
  const month = `${today().slice(0, 8)}01`;
  const presets: [string, string, string][] = [['اليوم', today(), today()], ['أمس', daysAgo(1), daysAgo(1)], ['7 أيام', daysAgo(6), today()], ['هذا الشهر', month, today()]];
  const active = presets.find(([, a, b]) => a === from && b === to)?.[0] ?? '';
  return <div className="range"><Segments label="الفترة" value={active} onValue={(v) => { const p = presets.find((x) => x[0] === v)!; onRange(p[1], p[2]); }} options={presets.map(([l]) => [l, l])} />
    <input className="input" type="date" aria-label="من" value={from} max={to} onChange={(e) => e.target.value && onRange(e.target.value, to < e.target.value ? e.target.value : to)} />
    <input className="input" type="date" aria-label="إلى" value={to} min={from} onChange={(e) => e.target.value && onRange(from, e.target.value)} /></div>;
}

const REFUND: Record<string, string> = { cash: 'نقدًا', bank: 'على الفيزا أو المحفظة', credit: 'على حساب العميل', due: 'من قيمة التوصيل' };
const DELIVERY = { out: ['warn', 'مع الطيار'], done: ['good', 'تم التحصيل'], returned: ['bad', 'لم يُستلم'] } as const;

export function SaleCard({ id, onClose }: { id: number; onClose(): void }) {
  const can = useCan();
  const { data, error } = useApi('sales.get', { id });
  const [back, setBack] = useState(false);
  const [settle, setSettle] = useState(false);
  if (error) return <Modal title="الفاتورة" onClose={onClose}><Empty title={error} /></Modal>;
  if (!data) return null;
  const { sale: s, items, returns } = data;
  const left = items.some((i) => i.qty > i.returned);
  return <Modal size="l" title={`فاتورة ${s.id}`} onClose={onClose} footer={<>
    {s.delivery === 'out' && <Button kind="main" onClick={() => setSettle(true)}><Bike />تحصيل أو إرجاع الطلب</Button>}
    <Button onClick={() => printReceipt(id).catch(problem)}><Printer />طباعة</Button>
    {can('returns') && left && <Button onClick={() => setBack(true)}><Undo2 />مرتجع</Button>}</>}>
    <dl className="facts">
      <div><dt>الوقت</dt><dd>{whenText(s.at)}</dd></div><div><dt>البائع</dt><dd>{s.user}</dd></div>{s.customer && <div><dt>العميل</dt><dd>{s.customer}</dd></div>}
      {s.delivery && <><div><dt>التوصيل</dt><dd><Tag kind={DELIVERY[s.delivery][0]}>{DELIVERY[s.delivery][1]}</Tag></dd></div><div><dt>المستلم</dt><dd>{s.to_name}، <span className="num">{s.to_phone}</span></dd></div><div><dt>العنوان</dt><dd>{s.to_address}</dd></div>{s.driver && <div><dt>الطيار</dt><dd>{s.driver}</dd></div>}</>}
      {s.patient && <div><dt>المريض</dt><dd>{s.patient}، {s.doctor}</dd></div>}
    </dl>
    <Table rows={items} empty={null} columns={[
      { head: 'الصنف', grow: true, cell: (i) => <span dir="auto">{i.name}</span> }, { head: 'الكمية', cell: (i) => qtyText(i.qty, i) }, { head: 'الصلاحية', cell: (i) => <Expiry date={i.expiry} /> },
      { head: 'مرتجع', cell: (i) => i.returned > 0 && <span className="neg">{qtyText(i.returned, i)}</span> }, { head: 'السعر', num: true, cell: (i) => <Money v={i.gross} /> },
    ]} />
    <div className="sums">
      {s.subtotal !== s.total && <div className="sum"><span>المجموع</span><Money v={s.subtotal} /></div>}{!!s.discount && <div className="sum"><span>الخصم</span><Money v={-s.discount} /></div>}{!!s.delivery_fee && <div className="sum"><span>التوصيل</span><Money v={s.delivery_fee} /></div>}
      <div className="total"><span>الإجمالي</span><Money v={s.total} /></div>
      {!!s.paid_cash && <div className="sum"><span>مدفوع نقدًا</span><Money v={s.paid_cash} /></div>}{!!s.paid_bank && <div className="sum"><span>مدفوع فيزا أو محفظة</span><Money v={s.paid_bank} /></div>}{!!s.credit && <div className="sum"><span>على حساب العميل</span><Money v={s.credit} /></div>}{!!s.due && <div className="sum"><span>مطلوب من الطيار</span><Money v={s.due} /></div>}
    </div>
    {returns.length > 0 && <><h3>المرتجعات</h3><Table rows={returns} empty={null} columns={[{ head: 'الوقت', cell: (r) => whenText(r.at) }, { head: 'طريقة الرد', cell: (r) => REFUND[r.method] }, { head: 'السبب', grow: true, cell: (r) => r.reason }, { head: 'المستخدم', cell: (r) => r.user }, { head: 'المبلغ', num: true, cell: (r) => <Money v={r.refund} /> }]} /></>}
    {back && <ReturnForm data={data} onClose={() => setBack(false)} />}
    {settle && <Settle id={id} due={s.due} hasCustomer={!!s.customer_id} onClose={() => setSettle(false)} />}
  </Modal>;
}

function ReturnForm({ data: { sale, items }, onClose }: { data: Awaited<ReturnType<(typeof api)['sales.get']>>; onClose(): void }) {
  const rows = items.filter((i) => i.qty > i.returned);
  const [qty, setQty] = useState<Record<number, number | null>>({});
  const [waste, setWaste] = useState<Record<number, boolean>>({});
  const paid = sale.paid_cash + sale.paid_bank;
  const [method, setMethod] = useState<'cash' | 'bank' | 'credit'>(sale.customer_id && !paid ? 'credit' : sale.paid_bank ? 'bank' : 'cash');
  const [reason, setReason] = useState('');
  const parts = rows.filter((r) => qty[r.id]).map((r) => ({ saleItemId: r.id, qty: qty[r.id]!, restock: !waste[r.id] }));
  const over = rows.find((r) => (qty[r.id] ?? 0) > r.qty - r.returned);
  // Same rounding as the server: each item returns its own share of the discount.
  const money = rows.reduce((a, r) => a + (qty[r.id] ? Math.round((r.net * (r.returned + qty[r.id]!)) / r.qty) - Math.round((r.net * r.returned) / r.qty) : 0), 0);
  return <FormModal size="l" title={`مرتجع من فاتورة ${sale.id}`} label="تسجيل المرتجع" done="تم تسجيل المرتجع" valid={parts.length > 0 && !over} onClose={onClose} save={() => api['sales.return']({ saleId: sale.id, parts, method, reason })}>
    <div className="return-list">{rows.map((r) => <div key={r.id} className="return-row"><div><strong dir="auto">{r.name}</strong><small>المتبقي في الفاتورة {qtyText(r.qty - r.returned, r)}</small></div>
      <QtyInput pack={r} value={qty[r.id] ?? null} onValue={(v) => setQty((o) => ({ ...o, [r.id]: v }))} /><Button kind="quiet" onClick={() => setQty((o) => ({ ...o, [r.id]: r.qty - r.returned }))}>الكل</Button>
      <Check label="لا يصلح للبيع" checked={!!waste[r.id]} onValue={(v) => setWaste((o) => ({ ...o, [r.id]: v }))} /></div>)}</div>
    {over && <p className="neg">كمية {over.name} أكبر من المتبقي في الفاتورة.</p>}
    {sale.delivery === 'out' ? <p className="note">الطلب لم يُحصّل بعد، لذلك يُخصم المرتجع من المبلغ المطلوب من الطيار.</p> :
      <div className="field"><span className="field-label">رد المبلغ</span><Segments label="رد المبلغ" value={method} onValue={setMethod} options={[['cash', 'نقدًا من الدرج'], ['bank', 'فيزا أو محفظة'], ...(sale.customer_id ? [['credit', 'خصم من حساب العميل'] as ['credit', string]] : [])]} /></div>}
    <Field label="السبب"><Text value={reason} onValue={setReason} placeholder="اختياري" /></Field>
    <div className="total"><span>المبلغ المردود</span><Money v={over ? 0 : money} /></div>
  </FormModal>;
}

function Settle({ id, due, hasCustomer, onClose }: { id: number; due: number; hasCustomer: boolean; onClose(): void }) {
  const can = useCan();
  const [how, setHow] = useState<'cash' | 'bank' | 'credit' | 'cancel'>('cash');
  return <FormModal size="s" title={`طلب ${id}`} label={how === 'cancel' ? 'إرجاع الطلب للمخزون' : 'تسجيل التحصيل'} done="تم التسجيل" onClose={onClose}
    save={() => (how === 'cancel' ? api['delivery.cancel']({ saleId: id }) : api['delivery.settle']({ saleId: id, method: how }))}>
    <div className="total"><span>المطلوب من الطيار</span><Money v={due} /></div>
    <div className="radio-list" role="radiogroup" aria-label="نتيجة الطلب">{([['cash', 'استلمت المبلغ نقدًا'], ['bank', 'دفع العميل بفيزا أو محفظة'], ...(hasCustomer && can('customers') ? [['credit', 'يُضاف على حساب العميل']] : []), ['cancel', 'العميل لم يستلم، رجّع الأصناف للمخزون']] as [typeof how, string][])
      .map(([v, l]) => <label key={v}><input type="radio" name="how" checked={how === v} onChange={() => setHow(v)} />{l}</label>)}</div>
  </FormModal>;
}

export function Sales() {
  const { arg } = useSession();
  const [q, setQ] = useState('');
  const [range, setRange] = useState([today(), today()]);
  const [open, setOpen] = useState<number | null>(arg ? Number(arg) : null);
  const { data, error } = useApi('sales.list', { from: range[0], to: range[1], q }, q ? 200 : 0);
  return <><PageHead title="الفواتير والمرتجعات" />
    <div className="toolbar"><Text aria-label="بحث" className="input search" autoFocus value={q} onValue={setQ} placeholder="رقم الفاتورة، أو اسم العميل، أو اسم الدواء" /><Range from={range[0]} to={range[1]} onRange={(a, b) => setRange([a, b])} /></div>
    <Table rows={data} error={error} onRow={(s) => setOpen(s.id)} empty={<Empty title="لا توجد فواتير في هذه الفترة">للمرتجع بدون رقم الفاتورة: اكتب اسم الدواء ووسّع الفترة.</Empty>} columns={[
      { head: 'الرقم', cell: (s) => <span className="num">{s.id}</span> }, { head: 'الوقت', cell: (s) => whenText(s.at) }, { head: 'العميل', grow: true, cell: (s) => s.customer },
      { head: 'الدفع', cell: (s) => <>{s.delivery && <Tag kind={DELIVERY[s.delivery][0]}>{DELIVERY[s.delivery][1]}</Tag>} {s.credit > 0 && <Tag kind="warn">آجل</Tag>} {s.refunded > 0 && <Tag kind="bad">مرتجع</Tag>} {!s.delivery && !s.credit && (s.paid_bank ? 'فيزا أو محفظة' : 'نقدي')}</> },
      { head: 'البائع', cell: (s) => s.user }, { head: 'الإجمالي', num: true, cell: (s) => <Money v={s.total} /> },
    ]} />
    {open !== null && <SaleCard id={open} onClose={() => setOpen(null)} />}</>;
}

export function DeliveryPage() {
  const [range, setRange] = useState([daysAgo(6), today()]);
  const [open, setOpen] = useState<number | null>(null);
  const { data, error } = useApi('sales.list', { from: range[0], to: range[1], delivery: true });
  const [run, busy] = useAction();
  const out = data?.filter((s) => s.delivery === 'out');
  return <><PageHead title="التوصيل" /><div className="toolbar"><Range from={range[0]} to={range[1]} onRange={(a, b) => setRange([a, b])} />{!!out?.length && <span className="toolbar-sum">مع الطيارين <Money v={out.reduce((a, s) => a + s.due, 0)} />، عدد الطلبات {out.length}</span>}</div>
    <Table rows={data && [...data].sort((a, b) => Number(b.delivery === 'out') - Number(a.delivery === 'out'))} error={error} onRow={(s) => setOpen(s.id)} empty={<Empty title="لا توجد طلبات توصيل">تُسجل من شاشة البيع باختيار "توصيل" بدل الدفع النقدي.</Empty>} columns={[
      { head: 'الفاتورة', cell: (s) => <span className="num">{s.id}</span> }, { head: 'الوقت', cell: (s) => whenText(s.at) }, { head: 'المستلم', cell: (s) => <>{s.to_name}<small className="sub num">{s.to_phone}</small></> }, { head: 'العنوان', grow: true, cell: (s) => s.to_address },
      { head: 'الطيار', cell: (s) => s.driver }, { head: 'الحالة', cell: (s) => <Tag kind={DELIVERY[s.delivery!][0]}>{DELIVERY[s.delivery!][1]}</Tag> }, { head: 'المطلوب', num: true, cell: (s) => <Money v={s.delivery === 'out' ? s.due : s.total - s.refunded} /> },
      { head: '', cell: (s) => s.delivery === 'out' && <Button disabled={busy} onClick={(e) => { e.stopPropagation(); run(() => api['delivery.settle']({ saleId: s.id, method: 'cash' }), 'تم تسجيل التحصيل نقدًا'); }}>استلمت المبلغ</Button> },
    ]} />
    {open !== null && <SaleCard id={open} onClose={() => setOpen(null)} />}</>;
}
