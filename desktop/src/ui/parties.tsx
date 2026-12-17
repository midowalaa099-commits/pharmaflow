import { Plus, Printer } from 'lucide-react';
import { useState } from 'react';
import { type Account, ACCOUNTS } from '../shared/access';
import { egp } from '../shared/units';
import { api, dateText, problem, today, useAction, useApi, useSession, whenText } from './lib';
import { Button, Check, Empty, Field, FormModal, Modal, Money, MoneyInput, PageHead, Select, Table, Text } from './kit';
import { printSheet } from './print';

type Kind = 'customer' | 'supplier';
interface PartyLike { id: number; name: string; phone: string | null; address: string | null; note?: string | null; credit_limit?: number | null }
const LEDGER: Record<string, string> = { opening: 'رصيد سابق', sale: 'فاتورة بيع', payment: 'سداد', return: 'مرتجع', purchase: 'فاتورة شراء', purchase_cancel: 'إلغاء فاتورة شراء' };
export const ACCOUNT_OPTIONS = Object.entries(ACCOUNTS) as [Account, string][];

export function PartyForm({ kind, party, name: start = '', onClose, onSaved }: { kind: Kind; party?: PartyLike; name?: string; onClose(): void; onSaved?(p: { id: number; name: string; phone: string | null; address: string | null }): void }) {
  const numeric = /^[\d٠-٩ +]+$/.test(start);
  const { user } = useSession();
  const [f, setF] = useState({ name: party?.name ?? (numeric ? '' : start), phone: party?.phone ?? (numeric ? start : ''), address: party?.address ?? '', note: party?.note ?? '' });
  const [limit, setLimit] = useState<number | null>(party?.credit_limit ?? null);
  const [opening, setOpening] = useState<number | null>(null);
  const full = user.perms.includes(kind === 'customer' ? 'customers' : 'purchases');
  const put = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));
  return <FormModal title={party ? 'تعديل البيانات' : kind === 'customer' ? 'عميل جديد' : 'مورد جديد'} valid={!!f.name.trim()} done="تم الحفظ" onClose={onClose}
    save={async () => { const id = await api['parties.save']({ ...f, kind, id: party?.id, creditLimit: limit, opening: opening ?? undefined }); onSaved?.({ id, name: f.name.trim(), phone: f.phone || null, address: f.address || null }); }}>
    <div className="grid"><Field label="الاسم"><Text value={f.name} onValue={put('name')} /></Field><Field label="التليفون"><Text dir="ltr" inputMode="tel" value={f.phone} onValue={put('phone')} /></Field><Field label="العنوان" wide><Text value={f.address} onValue={put('address')} /></Field>
      {full && !party && <Field label={kind === 'customer' ? 'مبلغ عليه من قبل' : 'مبلغ له من قبل'}><MoneyInput placeholder="0" value={opening} onValue={setOpening} /></Field>}
      {full && kind === 'customer' && <Field label="أقصى مبلغ آجل" hint="اتركه فارغًا بدون حد"><MoneyInput value={limit} onValue={setLimit} /></Field>}<Field label="ملاحظة"><Text value={f.note} onValue={put('note')} /></Field></div></FormModal>;
}

function Pay({ kind, party, onClose }: { kind: Kind; party: { id: number; name: string; balance: number }; onClose(): void }) {
  const owed = Math.abs(party.balance);
  const [amount, setAmount] = useState<number | null>(owed);
  const [account, setAccount] = useState<Account>(kind === 'customer' ? 'drawer' : 'safe');
  const [note, setNote] = useState('');
  const incoming = (kind === 'customer') === party.balance > 0;
  return <FormModal title={incoming ? `تحصيل من ${party.name}` : `دفع إلى ${party.name}`} label={incoming ? 'تسجيل التحصيل' : 'تسجيل الدفع'} done="تم تسجيل المبلغ" valid={!!amount && amount <= owed} onClose={onClose} save={() => api['parties.pay']({ id: party.id, kind, amount: amount!, account, note })}>
    <div className="total"><span>إجمالي المتبقي</span><Money v={owed} /></div>
    <div className="grid"><Field label="المبلغ" hint={amount !== null && amount > owed ? 'أكبر من المتبقي' : undefined}><MoneyInput value={amount} onValue={setAmount} autoFocus /></Field><Field label={incoming ? 'يدخل إلى' : 'يخرج من'}><Select value={account} onValue={(v) => setAccount(v as Account)} options={ACCOUNT_OPTIONS} /></Field><Field label="ملاحظة" wide><Text value={note} onValue={setNote} /></Field></div></FormModal>;
}

function Statement({ id, kind, onClose }: { id: number; kind: Kind; onClose(): void }) {
  const { data } = useApi('parties.statement', { id, kind });
  const [pay, setPay] = useState(false);
  const [edit, setEdit] = useState(false);
  const [run, busy] = useAction();
  if (!data) return null;
  const { party, rows } = data;
  const b = party.balance;
  return <Modal size="l" title={party.name} onClose={onClose} footer={<>{b !== 0 && <Button kind="main" onClick={() => setPay(true)}>{(kind === 'customer') === b > 0 ? 'تحصيل مبلغ' : 'دفع مبلغ'}</Button>}<Button onClick={() => setEdit(true)}>تعديل البيانات</Button>
    <Button disabled={!rows.length} onClick={() => printSheet({ title: `كشف حساب ${party.name}`, sub: dateText(today()), head: ['التاريخ', 'البيان', 'المبلغ', 'الرصيد'], rows: [...rows].reverse().map((r) => [dateText(r.at), `${LEDGER[r.type]} ${r.note ?? r.ref_id ?? ''}`, egp(r.amount), egp(r.balance)]) }).catch(problem)}><Printer />طباعة كشف حساب</Button>
    {b === 0 && <Button kind="quiet" disabled={busy} onClick={async () => { if (await run(() => api['parties.archive']({ id, kind }), 'تم الحذف')) onClose(); }}>حذف</Button>}</>}>
    <dl className="facts"><div><dt>{b < 0 ? (kind === 'customer' ? 'له عندنا' : 'لنا عنده') : kind === 'customer' ? 'المتبقي عليه' : 'المتبقي له'}</dt><dd className="big-num"><Money v={Math.abs(b)} /></dd></div><div><dt>التليفون</dt><dd className="num">{party.phone ?? 'غير مسجل'}</dd></div><div><dt>العنوان</dt><dd>{party.address ?? 'غير مسجل'}</dd></div>{party.note && <div><dt>ملاحظة</dt><dd>{party.note}</dd></div>}</dl>
    <Table rows={rows} empty={<Empty title="لا توجد حركات على الحساب" />} columns={[{ head: 'الوقت', cell: (r) => whenText(r.at) }, { head: 'البيان', grow: true, cell: (r) => <>{LEDGER[r.type]} {r.ref_id && <span className="num">{r.ref_id}</span>} {r.note}</> }, { head: 'المستخدم', cell: (r) => r.user }, { head: 'المبلغ', num: true, cell: (r) => <Money sign v={r.amount} /> }, { head: 'الرصيد', num: true, cell: (r) => <Money v={r.balance} /> }]} />
    {pay && <Pay kind={kind} party={party} onClose={() => setPay(false)} />}{edit && <PartyForm kind={kind} party={party} onClose={() => setEdit(false)} />}</Modal>;
}

export function Parties({ kind }: { kind: Kind }) {
  const [q, setQ] = useState('');
  const [debt, setDebt] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const [add, setAdd] = useState(false);
  const { data, error } = useApi('parties.search', { kind, q, debtOnly: debt }, q ? 150 : 0);
  const c = kind === 'customer';
  return <><PageHead title={c ? 'العملاء والآجل' : 'الموردون'}><Button kind="main" onClick={() => setAdd(true)}><Plus />{c ? 'عميل جديد' : 'مورد جديد'}</Button></PageHead>
    <div className="toolbar"><Text aria-label="بحث" className="input search" autoFocus value={q} onValue={setQ} placeholder="الاسم أو التليفون" /><Check label={c ? 'من عليه حساب فقط' : 'من له حساب فقط'} checked={debt} onValue={setDebt} />{!!data?.length && <span className="toolbar-sum">{c ? 'إجمالي الديون لنا' : 'إجمالي المطلوب منا'} <Money v={data.reduce((a, p) => a + Math.max(0, p.balance), 0)} /></span>}</div>
    <Table rows={data} error={error} onRow={(p) => setOpen(p.id)} empty={<Empty title={q || debt ? 'لا توجد نتائج' : c ? 'لا يوجد عملاء بعد' : 'لا يوجد موردون بعد'}>{!q && !debt && (c ? 'يُضاف العميل هنا أو أثناء البيع الآجل والتوصيل.' : 'أضف شركات التوزيع التي تشتري منها.')}</Empty>} columns={[
      { head: 'الاسم', grow: true, cell: (p) => p.name }, { head: 'التليفون', cell: (p) => <span className="num">{p.phone}</span> }, { head: 'آخر حركة', cell: (p) => p.last_at && dateText(p.last_at) }, { head: c ? 'عليه' : 'له', num: true, cell: (p) => <span className={p.balance > 0 ? 'neg' : ''}><Money v={p.balance} /></span> }]} />
    {open !== null && <Statement id={open} kind={kind} onClose={() => setOpen(null)} />}{add && <PartyForm kind={kind} onClose={() => setAdd(false)} />}</>;
}
