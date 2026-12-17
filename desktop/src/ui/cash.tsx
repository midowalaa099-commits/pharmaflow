import { useRef, useState } from 'react';
import { type Account, ACCOUNTS, CASH_TYPES } from '../shared/access';
import { egp } from '../shared/units';
import { api, today, useApi, useCan, useSession, whenText } from './lib';
import { Button, Empty, Field, FormModal, Modal, Money, MoneyInput, PageHead, Select, Suggest, Table, Text } from './kit';
import { ACCOUNT_OPTIONS } from './parties';
import { Range } from './sales';

type Move = 'expense' | 'deposit' | 'withdraw' | 'transfer';
const MOVES: Record<Move, string> = { expense: 'تسجيل مصروف', deposit: 'إيداع نقدية', withdraw: 'سحب لصاحب الصيدلية', transfer: 'تحويل بين الخزائن' };

export function CloseShift({ onClose }: { onClose(): void }) {
  const can = useCan();
  const { data: shift } = useApi('shift.current', {});
  const [counted, setCounted] = useState<number | null>(null);
  const [toSafe, setToSafe] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const closed = useRef(false);
  const [result, setResult] = useState<{ expected: number; counted: number; difference: number } | null>(null);
  if (result) return <Modal size="s" title="تم إغلاق الوردية" onClose={onClose} footer={<Button kind="main" onClick={onClose}>تم</Button>}><div className="sums">
    <div className="sum"><span>المفروض في الدرج</span><Money v={result.expected} /></div><div className="sum"><span>الموجود فعلًا</span><Money v={result.counted} /></div>
    <div className="total"><span>{result.difference === 0 ? 'مطابق' : result.difference < 0 ? 'عجز' : 'زيادة'}</span><Money v={Math.abs(result.difference)} /></div></div></Modal>;
  if (!shift) return null;
  return <FormModal size="s" title="إغلاق الوردية" label="إغلاق الوردية" valid={counted !== null && (toSafe ?? 0) <= counted} onClose={() => { if (!closed.current) onClose(); }}
    save={async () => { const r = await api['shift.close']({ counted: counted!, toSafe: toSafe ?? 0, note }); closed.current = true; setResult(r); }}>
    <p className="note">بدأت {whenText(shift.opened_at)} مع {shift.user}. عدّ النقدية في الدرج واكتبها كما هي.</p>
    <div className="stack"><Field label="النقدية الموجودة في الدرج"><MoneyInput className="big" value={counted} onValue={setCounted} autoFocus /></Field><Field label="كم ستنقل منها للخزينة الرئيسية؟" hint="الباقي يظل في الدرج للوردية القادمة"><MoneyInput placeholder="0" value={toSafe} onValue={setToSafe} /></Field>
      <Field label="ملاحظة"><Text value={note} onValue={setNote} /></Field></div>{can('cash') && shift.expected !== null && counted !== null && <p className={counted < shift.expected ? 'neg' : 'pos'}>المفروض {egp(shift.expected)}، الفرق <Money sign v={counted - shift.expected} /></p>}</FormModal>;
}
function MoveForm({ type, categories, onClose }: { type: Move; categories: string[]; onClose(): void }) {
  const [account, setAccount] = useState<Account>(type === 'deposit' ? 'safe' : 'drawer');
  const [to, setTo] = useState<Account>('safe');
  const [amount, setAmount] = useState<number | null>(null);
  const [category, setCategory] = useState('');
  const [note, setNote] = useState('');
  return <FormModal title={MOVES[type]} done="تم التسجيل" valid={!!amount && (type !== 'expense' || !!category.trim()) && (type !== 'transfer' || to !== account)} onClose={onClose} save={() => api['cash.move']({ type, account, to: type === 'transfer' ? to : undefined, amount: amount!, category, note })}>
    <div className="grid"><Field label="المبلغ"><MoneyInput value={amount} onValue={setAmount} autoFocus /></Field>{type === 'expense' && <Field label="بند المصروف"><Suggest value={category} onValue={setCategory} options={[...new Set(['إيجار', 'كهرباء', 'مرتبات', 'مياه', 'نظافة', 'أكياس ومطبوعات', ...categories])]} /></Field>}
      <Field label={type === 'deposit' ? 'يدخل إلى' : 'يخرج من'}><Select value={account} onValue={(v) => setAccount(v as Account)} options={ACCOUNT_OPTIONS} /></Field>{type === 'transfer' && <Field label="إلى"><Select value={to} onValue={(v) => setTo(v as Account)} options={ACCOUNT_OPTIONS} /></Field>}<Field label="ملاحظة" wide><Text value={note} onValue={setNote} /></Field></div></FormModal>;
}

export function Cash() {
  const [range, setRange] = useState([today(), today()]);
  const [move, setMove] = useState<Move | null>(null);
  const [close, setClose] = useState(false);
  const { data, error } = useApi('cash.overview', { from: range[0], to: range[1] });
  const { data: shift } = useApi('shift.current', {});
  const { data: shifts } = useApi('shift.list', {});
  const { go } = useSession();
  return <><PageHead title="الخزينة والورديات"><Button kind="main" onClick={() => setMove('expense')}>{MOVES.expense}</Button>{(['deposit', 'withdraw', 'transfer'] as Move[]).map((m) => <Button key={m} onClick={() => setMove(m)}>{MOVES[m]}</Button>)}{shift ? <Button onClick={() => setClose(true)}>إغلاق الوردية</Button> : <Button onClick={() => go('pos')}>فتح وردية</Button>}</PageHead>
    <div className="accounts">{ACCOUNT_OPTIONS.map(([k, l]) => <div key={k}><span>{l}</span><strong><Money v={data?.balances[k] ?? 0} /></strong>{(data?.balances[k] ?? 0) < 0 && <small className="neg">خرج منها أكثر مما سُجل فيها. سجّل النقدية الموجودة من زر إيداع نقدية.</small>}</div>)}</div>
    <div className="toolbar"><Range from={range[0]} to={range[1]} onRange={(a, b) => setRange([a, b])} /></div>
    <Table rows={data?.rows} error={error} empty={<Empty title="لا توجد حركات في هذه الفترة" />} columns={[{ head: 'الوقت', cell: (r) => whenText(r.at) }, { head: 'الحركة', cell: (r) => <>{CASH_TYPES[r.type]}{(r.type === 'sale' || r.type === 'refund') && <>، فاتورة <span className="num">{r.ref_id}</span></>}</> }, { head: 'البيان', grow: true, cell: (r) => [r.category, r.note].filter(Boolean).join('، ') }, { head: 'الخزينة', cell: (r) => ACCOUNTS[r.account] }, { head: 'المستخدم', cell: (r) => r.user }, { head: 'المبلغ', num: true, cell: (r) => <Money sign v={r.amount} /> }]} />
    {!!shifts?.length && <><h3>الورديات السابقة</h3><Table rows={shifts} empty={null} columns={[{ head: 'من', cell: (s) => whenText(s.opened_at) }, { head: 'إلى', cell: (s) => whenText(s.closed_at) }, { head: 'المستخدم', grow: true, cell: (s) => s.user }, { head: 'مبيعات نقدية', num: true, cell: (s) => <Money v={s.sales} /> }, { head: 'المفروض', num: true, cell: (s) => <Money v={s.expected} /> }, { head: 'الفعلي', num: true, cell: (s) => <Money v={s.counted} /> }, { head: 'الفرق', num: true, cell: (s) => <Money sign v={s.counted - s.expected} /> }]} /></>}
    {move && <MoveForm type={move} categories={data?.categories ?? []} onClose={() => setMove(null)} />}{close && <CloseShift onClose={() => setClose(false)} />}</>;
}
