import { Banknote, Bike, CreditCard, Minus, NotebookPen, Plus, Printer, Trash2, UserRound, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { PartyRow } from '../main/accounts';
import type { ProductRow } from '../main/catalog';
import { egp, expiryText, type Pack, priceOf, qtyText, type Unit, unitSize } from '../shared/units';
import { api, newKey, problem, toast, today, useAction, useApi, useCan, useDraft } from './lib';
import { Button, cx, Empty, Expiry, Field, isDigits, Modal, Money, MoneyInput, NumberInput, Picker, Segments, StockView, Suggest, Text, UnitPicker } from './kit';
import { PartyForm } from './parties';
import { printReceipt } from './print';
import { ProductCard, ProductForm } from './products';
import { useScan } from './scan';

interface Line extends Pack { id: string; productId: number; name: string; unit: Unit; qty: number; batchId: number | null }
type Method = 'cash' | 'bank' | 'credit' | 'delivery';
interface Cart {
  key: string; lines: Line[]; discType: 'percent' | 'amount'; disc: number | null; method: Method; tendered: number | null; paidCash: number | null;
  customer: { id: number; name: string; phone: string | null; address: string | null } | null;
  to: { name: string; phone: string; address: string; driver: string; fee: number | null }; patient: string; doctor: string;
}
const emptyCart = (): Cart => ({
  key: newKey(), lines: [], discType: 'percent', disc: null, method: 'cash', tendered: null, paidCash: null, customer: null,
  to: { name: '', phone: '', address: '', driver: '', fee: null }, patient: '', doctor: '',
});
const METHODS: [Method, React.ReactNode][] = [['cash', <><Banknote />نقدي</>], ['bank', <><CreditCard />فيزا أو محفظة</>], ['credit', <><NotebookPen />آجل</>], ['delivery', <><Bike />توصيل</>]];

export function Pos() {
  const { data: shift, error, loading } = useApi('shift.current', {});
  if (error) return <Empty title={error} />;
  if (loading && shift === undefined) return null;
  return shift ? <Counter /> : <OpenShift />;
}

function OpenShift() {
  const [amount, setAmount] = useState<number | null>(0);
  const [run, busy] = useAction();
  return <form className="open-shift panel" onSubmit={(e) => { e.preventDefault(); if (amount !== null) run(() => api['shift.open']({ opening: amount })); }}>
    <h1>بداية الوردية</h1><p>عدّ النقدية الموجودة في الدرج الآن واكتبها، ليظهر أي عجز أو زيادة عند الإغلاق.</p>
    <Field label="النقدية في الدرج"><MoneyInput className="big" value={amount} onValue={setAmount} autoFocus /></Field>
    <Button kind="main" type="submit" className="tall" disabled={busy || amount === null}>فتح الوردية</Button>
  </form>;
}

function Counter() {
  const can = useCan();
  const [draft, setDraft, ready] = useDraft<{ carts: Cart[]; at: number }>('pos', { carts: [emptyCart()], at: 0 });
  const at = Math.min(draft.at, draft.carts.length - 1);
  const cart = draft.carts[at];
  const put = (change: Partial<Cart> | ((c: Cart) => Partial<Cart>)) =>
    setDraft((d) => { const n = Math.min(d.at, d.carts.length - 1); return { ...d, carts: d.carts.map((c, i) => (i === n ? { ...c, ...(typeof change === 'function' ? change(c) : change) } : c)) }; });
  const [q, setQ] = useState('');
  const [current, setCurrent] = useState<string | null>(null);
  const [add, setAdd] = useState<{ barcode?: string; name?: string } | null>(null);
  const [card, setCard] = useState<number | null>(null);
  const [newCustomer, setNewCustomer] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: number; change: number; total: number; method: Method } | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const [run, busy] = useAction();
  const { data: found } = useApi('products.search', q.trim() ? { q, limit: 30 } : null, 80);
  const { data: set } = useApi('settings.get', {});

  const discount = { type: cart.discType, value: cart.disc ?? 0 };
  const lines = cart.lines.map(({ productId, unit, qty, batchId }) => ({ productId, unit, qty, batchId }));
  const quote = useApi('sales.quote', cart.lines.length ? { lines, discount } : null);
  const fee = cart.method === 'delivery' ? cart.to.fee ?? 0 : 0;
  const total = (quote.data?.total ?? 0) + fee;
  const tendered = cart.tendered ?? total;
  const credit = cart.method === 'credit' ? total - (cart.paidCash ?? 0) : 0;
  const focusSearch = () => setTimeout(() => search.current?.focus(), 30);

  function addProduct(p: ProductRow, batchId: number | null = null) {
    const same = cart.lines.find((l) => l.productId === p.id && l.batchId === batchId);
    const line: Line = { id: newKey(), productId: p.id, name: p.name, strips: p.strips, pills: p.pills, unit: 'box', qty: 1, batchId };
    put((c) => ({ lines: same ? c.lines.map((l) => (l.id === same.id ? { ...l, qty: l.qty + 1 } : l)) : [...c.lines, line] }));
    setCurrent(same?.id ?? line.id);
    if (p.stock <= 0) toast(`${p.name}: لا توجد كمية متاحة`, true);
  }
  async function scanned(raw: string) {
    try {
      const { scan, product } = await api['products.scan']({ raw });
      if (scan.expiry && scan.expiry < today()) return toast('هذه العلبة منتهية الصلاحية. لا تبعها', true);
      if (!product) return can('products') ? setAdd({ barcode: scan.code }) : toast('هذا الباركود غير مسجل', true);
      // A 2D code says exactly which pack is in hand, so its own price and expiry are used.
      let batchId: number | null = null;
      if (scan.expiry || scan.lot) {
        const batches = await api['products.batches']({ id: product.id });
        if (batches.length > 1) batchId = (batches.find((b) => scan.lot && b.lot === scan.lot) ?? batches.find((b) => b.expiry?.slice(0, 7) === scan.expiry?.slice(0, 7)))?.id ?? null;
      }
      addProduct(product, batchId);
      setQ('');
    } catch (e) { problem(e); }
  }
  const dialogOpen = !!(add || card || newCustomer !== null || done);
  useScan(dialogOpen && !add ? () => {} : scanned);

  const edit = (id: string, change: Partial<Line>) => { setCurrent(id); put((c) => ({ lines: c.lines.map((l) => (l.id === id ? { ...l, ...change } : l)) })); };
  const remove = (id: string) => { put((c) => ({ lines: c.lines.filter((l) => l.id !== id) })); focusSearch(); };

  const blocker = !cart.lines.length ? 'أضف أول صنف' : quote.error ?? quote.data?.discountError ?? (quote.data?.lines.some((l) => l.error) ? 'راجع الكميات غير المتاحة' : null)
    ?? (cart.method === 'cash' && tendered < total ? 'المدفوع أقل من الإجمالي' : null)
    ?? (cart.method === 'credit' && !cart.customer ? 'اختر العميل' : null) ?? (cart.method === 'credit' && (cart.paidCash ?? 0) > total ? 'المدفوع أكبر من الإجمالي' : null)
    ?? (cart.method === 'delivery' && !(cart.to.name.trim() && cart.to.phone.trim() && cart.to.address.trim()) ? 'أكمل بيانات التوصيل' : null)
    ?? (quote.data?.controlled && !(cart.patient.trim() && cart.doctor.trim()) ? 'اكتب اسم المريض والطبيب' : null);
  const sellable = !blocker && !quote.loading && !!quote.data && !busy && ready;

  async function complete() {
    if (!sellable) { if (blocker && cart.lines.length) toast(blocker, true); return; }
    if (document.querySelector('.pay .invalid')) return toast('صحح الرقم المكتوب بالأحمر أولًا', true);
    const sold = cart;
    let result: { id: number; change: number } | undefined;
    const ok = await run(async () => {
      result = await api['sales.create']({
        key: sold.key, lines, discount, expectedTotal: total, method: sold.method, paidCash: sold.paidCash ?? 0, tendered: sold.method === 'cash' ? tendered : undefined,
        customerId: sold.customer?.id ?? null, delivery: sold.method === 'delivery' ? { ...sold.to, fee } : undefined, patient: sold.patient, doctor: sold.doctor,
      });
    });
    if (!ok || !result) return;
    // This cart is finished; other customers waiting in the tabs stay.
    setDraft((d) => { const left = d.carts.filter((c) => c.key !== sold.key); return { carts: left.length ? left : [emptyCart()], at: Math.max(0, left.length - 1) }; });
    setDone({ ...result, total, method: sold.method });
    if (set?.auto_print === '1') printReceipt(result.id).catch(problem);
  }
  const hold = () => { if (cart.lines.length && draft.carts.length < 6) { setDraft((d) => ({ carts: [...d.carts, emptyCart()], at: d.carts.length })); focusSearch(); } };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.querySelector('.modal')) return;
      if (e.key === 'F2') search.current?.focus();
      else if (e.key === 'F8') hold();
      else if (e.key === 'F12') complete();
      else if (['F4', 'F5', 'F6', 'F7'].includes(e.key)) put({ method: METHODS[Number(e.key[1]) - 4][0] });
      else {
        // With an empty search box the keyboard edits the highlighted line.
        const free = document.activeElement === document.body || (document.activeElement === search.current && !q);
        const i = cart.lines.findIndex((l) => l.id === current);
        const l = cart.lines[i];
        if (!free || !l) return;
        if (e.key === '+') edit(l.id, { qty: l.qty + 1 });
        else if (e.key === '-') { if (l.qty > 1) edit(l.id, { qty: l.qty - 1 }); }
        else if (e.key === 'Delete') remove(l.id);
        else if (e.key === 'ArrowDown') setCurrent(cart.lines[Math.min(i + 1, cart.lines.length - 1)].id);
        else if (e.key === 'ArrowUp') setCurrent(cart.lines[Math.max(i - 1, 0)].id);
        else return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!ready) return null;
  return <div className="pos">
    <section className="pos-main">
      <div className="pos-top">
        <Picker inputRef={search} autoFocus value={q} onValue={setQ} rows={found} placeholder="مرر العلبة على القارئ، أو اكتب اسم الدواء  (F2)" onPick={(p) => { addProduct(p); focusSearch(); }}
          onEnterText={(t) => { if (!isDigits(t)) return false; setQ(''); scanned(t); return true; }}
          render={(p) => <><span className="pick-name" dir="auto">{p.name}{p.name_ar && <small>{p.name_ar}</small>}</span><span className="pick-shelf">{p.shelf && `رف ${p.shelf}`}</span><StockView qty={p.stock} pack={p} /><Money v={p.box_price} /></>}>
          {found?.length === 0 && <div className="picker-none">لا يوجد صنف بهذا الاسم.
            {can('products') && <Button onMouseDown={(e) => e.preventDefault()} onClick={() => { setAdd({ name: q }); setQ(''); }}><Plus />إضافة صنف جديد</Button>}
            <Button onMouseDown={(e) => e.preventDefault()} onClick={() => run(async () => { await api['shortages.add']({ name: q }); setQ(''); }, 'تم تسجيله في كشف النواقص')}>تسجيل في النواقص</Button></div>}
        </Picker>
      </div>
      {draft.carts.length > 1 && <div className="tabs" role="tablist">{draft.carts.map((c, i) => <button key={c.key} type="button" role="tab" aria-selected={i === at} dir="auto" onClick={() => { setDraft({ ...draft, at: i }); focusSearch(); }}>
        {c.customer?.name ?? c.lines[0]?.name ?? 'فاتورة جديدة'}{c.lines.length > 1 && <small> و{c.lines.length - 1}</small>}</button>)}</div>}
      <div className="cart">
        {!cart.lines.length ? <Empty title="الفاتورة فارغة">مرر أول علبة على القارئ لتبدأ.</Empty> :
          cart.lines.map((l, i) => <CartRow key={l.id} line={l} quote={quote.data?.lines[i]} current={l.id === current} onSelect={() => setCurrent(l.id)} onEdit={(c) => edit(l.id, c)} onRemove={() => remove(l.id)} onCard={() => setCard(l.productId)} />)}
      </div>
    </section>

    <aside className="pay">
      <div className="pay-scroll">
        <Segments label="طريقة الدفع" value={cart.method} onValue={(method) => put({ method })} options={METHODS} />
        {quote.data?.controlled && <div className="rx"><strong>صنف جدول</strong><Field label="اسم المريض"><Text value={cart.patient} onValue={(patient) => put({ patient })} /></Field><Field label="اسم الطبيب"><Text value={cart.doctor} onValue={(doctor) => put({ doctor })} /></Field></div>}
        {(cart.method === 'credit' || cart.method === 'delivery' || cart.customer) && <CustomerPick cart={cart} put={put} onNew={setNewCustomer} />}
        {cart.method === 'delivery' && <Delivery cart={cart} put={put} />}
        {can('discount') && <div className="field"><span className="field-label">الخصم</span><div className="joined"><NumberInput whole={false} aria-label="الخصم" placeholder="0" value={cart.disc === null ? null : cart.discType === 'amount' ? cart.disc / 100 : cart.disc}
          onValue={(v) => put({ disc: v === null ? null : cart.discType === 'amount' ? Math.round(v * 100) : v })} />
          <Segments label="نوع الخصم" value={cart.discType} onValue={(discType) => put({ discType, disc: null })} options={[['percent', '%'], ['amount', 'جنيه']]} /></div></div>}
        {cart.method === 'cash' && <div className="field"><label className="field-label" htmlFor="tendered">استلمت من العميل</label>
          <MoneyInput id="tendered" placeholder={egp(total)} value={cart.tendered} onValue={(v) => put({ tendered: v })} />
          {total > 0 && <div className="notes">{[50, 100, 200].map((n) => Math.ceil(total / (n * 100)) * n * 100).filter((n, i, a) => n > total && a.indexOf(n) === i).map((n) => <button type="button" key={n} onClick={() => put({ tendered: n })}><span className="num">{n / 100}</span></button>)}</div>}</div>}
        {cart.method === 'credit' && <Field label="المدفوع الآن نقدًا"><MoneyInput placeholder="0" value={cart.paidCash} onValue={(v) => put({ paidCash: v })} /></Field>}
      </div>
      <div className="pay-total" aria-live="polite">
        {(quote.data?.discount || fee) ? <><div className="sum"><span>المجموع</span><Money v={quote.data?.subtotal ?? 0} /></div>{!!quote.data?.discount && <div className="sum"><span>الخصم</span><Money v={-quote.data.discount} /></div>}{!!fee && <div className="sum"><span>التوصيل</span><Money v={fee} /></div>}</> : null}
        <div className="total"><span>الإجمالي</span><Money v={total} /></div>
        {cart.method === 'cash' && tendered > total && <div className="change"><span>الباقي للعميل</span><Money v={tendered - total} /></div>}
        {cart.method === 'credit' && credit > 0 && <div className="change"><span>يُضاف على الحساب</span><Money v={credit} /></div>}
        <Button kind="main" className="sell" disabled={!sellable} onClick={complete}>{cart.lines.length && blocker ? blocker : cart.method === 'delivery' ? 'تسجيل الطلب' : 'إتمام البيع'}<kbd>F12</kbd></Button>
        <div className="pay-more"><Button kind="quiet" disabled={!cart.lines.length || draft.carts.length >= 6} onClick={hold}>عميل آخر <kbd>F8</kbd></Button>
          <Button kind="quiet" disabled={!cart.lines.length} onClick={() => { setDraft((d) => { const left = d.carts.filter((c) => c.key !== cart.key); return { carts: left.length ? left : [emptyCart()], at: 0 }; }); focusSearch(); }}>إلغاء الفاتورة</Button></div>
      </div>
    </aside>

    {add && <ProductForm barcode={add.barcode} name={add.name} onClose={() => { setAdd(null); focusSearch(); }} onSaved={(p) => addProduct(p)} />}
    {card !== null && <ProductCard id={card} onClose={() => setCard(null)} />}
    {newCustomer !== null && <PartyForm kind="customer" name={newCustomer} onClose={() => setNewCustomer(null)} onSaved={(c) => put({ customer: c, to: { ...cart.to, name: c.name, phone: c.phone ?? '', address: c.address ?? '' } })} />}
    {done && <Modal size="s" title={done.method === 'delivery' ? 'تم تسجيل الطلب' : 'تم البيع'} onClose={() => { setDone(null); focusSearch(); }} footer={<>
      <Button kind="main" autoFocus onClick={() => { setDone(null); focusSearch(); }}>بيع جديد</Button><Button onClick={() => printReceipt(done.id).catch(problem)}><Printer />طباعة</Button></>}>
      <div className="done"><div>فاتورة رقم <span className="num">{done.id}</span></div><div className="done-sum"><span>الإجمالي</span><Money v={done.total} /></div>{done.change > 0 && <div className="done-change"><span>الباقي للعميل</span><Money v={done.change} /></div>}</div>
    </Modal>}
  </div>;
}

interface QuoteLine { gross: number; error: string | null; available: number; pieces: { batchId: number; expiry: string | null; qty: number; boxPrice: number }[] }
function CartRow({ line: l, quote, current, onSelect, onEdit, onRemove, onCard }: { line: Line; quote?: QuoteLine; current: boolean; onSelect(): void; onEdit(c: Partial<Line>): void; onRemove(): void; onCard(): void }) {
  const { data: batches } = useApi('products.batches', { id: l.productId });
  const prices = new Set(quote?.pieces.map((p) => p.boxPrice));
  return <div className={cx('line', current && 'current', quote?.error && 'bad')} onClick={onSelect}>
    <div className="line-name"><button type="button" className="link" dir="auto" onClick={onCard}>{l.name}</button>
      <div className="line-sub">
        {batches && batches.length > 1 ? <select aria-label="الصلاحية" value={l.batchId ?? ''} onChange={(e) => onEdit({ batchId: e.target.value ? Number(e.target.value) : null })}>
          <option value="">الأقرب انتهاءً{quote?.pieces[0] ? `: ${expiryText(quote.pieces[0].expiry)}` : ''}</option>
          {batches.map((b) => <option key={b.id} value={b.id}>{expiryText(b.expiry)}، {qtyText(b.qty, l)}، {egp(b.box_price)}</option>)}</select>
          : batches?.[0] && <Expiry date={batches[0].expiry} />}
        {quote?.error ? <strong className="neg">المتاح {qtyText(quote.available, l)}</strong> : prices.size > 1 && <span className="warn-text">بسعرين: {[...prices].map(egp).join(' و ')}</span>}
      </div></div>
    <UnitPicker pack={l} unit={l.unit} onUnit={(unit) => onEdit({ unit })} />
    <div className="stepper"><button type="button" aria-label="زيادة" onClick={() => onEdit({ qty: l.qty + 1 })}><Plus /></button>
      <NumberInput aria-label={`كمية ${l.name}`} value={l.qty} onValue={(v) => { if (v && v > 0 && v <= 100000) onEdit({ qty: v }); }} />
      <button type="button" aria-label="نقص" disabled={l.qty <= 1} onClick={() => onEdit({ qty: l.qty - 1 })}><Minus /></button></div>
    <div className="line-price"><Money v={quote?.gross ?? 0} />{l.qty > 1 && quote && prices.size === 1 && <small className="num">{l.qty} × {egp(priceOf(unitSize(l.unit, l), quote.pieces[0].boxPrice, l))}</small>}</div>
    <button type="button" className="icon-btn" aria-label={`حذف ${l.name}`} onClick={(e) => { e.stopPropagation(); onRemove(); }}><Trash2 /></button>
  </div>;
}

type Put = (c: Partial<Cart>) => void;
function CustomerPick({ cart, put, onNew }: { cart: Cart; put: Put; onNew(name: string): void }) {
  const [q, setQ] = useState('');
  const { data } = useApi('parties.search', q.trim() ? { kind: 'customer', q, limit: 20 } : null, 100);
  const pick = (c: PartyRow) => put({ customer: { id: c.id, name: c.name, phone: c.phone, address: c.address }, to: { ...cart.to, name: c.name, phone: c.phone ?? '', address: c.address ?? '' } });
  if (cart.customer) return <div className="chosen"><UserRound /><span>{cart.customer.name}<small className="num">{cart.customer.phone}</small></span><button type="button" className="icon-btn" aria-label="إزالة العميل" onClick={() => put({ customer: null })}><X /></button></div>;
  return <Picker value={q} onValue={setQ} rows={data} onPick={pick} placeholder="اسم العميل أو تليفونه" render={(c) => <><span className="pick-name">{c.name}</span><span className="num">{c.phone}</span>{c.balance > 0 && <span className="neg">عليه {egp(c.balance)}</span>}</>}>
    <div className="picker-none"><Button onMouseDown={(e) => e.preventDefault()} onClick={() => { onNew(q); setQ(''); }}><Plus />عميل جديد</Button></div></Picker>;
}
function Delivery({ cart, put }: { cart: Cart; put: Put }) {
  const { data: drivers } = useApi('delivery.drivers', {});
  const set = (c: Partial<Cart['to']>) => put({ to: { ...cart.to, ...c } });
  return <div className="stack">
    <Field label="اسم المستلم"><Text value={cart.to.name} onValue={(name) => set({ name })} /></Field><Field label="التليفون"><Text dir="ltr" inputMode="tel" value={cart.to.phone} onValue={(phone) => set({ phone })} /></Field>
    <Field label="العنوان"><Text value={cart.to.address} onValue={(address) => set({ address })} /></Field>
    <div className="grid"><Field label="الطيار"><Suggest options={drivers ?? []} value={cart.to.driver} onValue={(driver) => set({ driver })} /></Field><Field label="رسوم التوصيل"><MoneyInput placeholder="0" value={cart.to.fee} onValue={(v) => set({ fee: v })} /></Field></div>
  </div>;
}
