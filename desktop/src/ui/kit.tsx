import { CalendarDays, X } from 'lucide-react';
import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { egp, expiryText, type Pack, parseEgp, parseExpiry, parseNum, qtyText, splitQty, type Unit, UNIT_NAME, unitsOf, unitSize } from '../shared/units';
import { dateText, toast, today, useAction } from './lib';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Button({ kind = 'plain', className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: 'main' | 'plain' | 'quiet' | 'danger' }) {
  return <button type="button" className={cx('btn', `btn-${kind}`, className)} {...p} />;
}

export function Field({ label, hint, children, wide }: { label: string; hint?: ReactNode; children: ReactNode; wide?: boolean }) {
  return <label className={cx('field', wide && 'wide')}><span className="field-label">{label}</span>{children}{hint && <span className="field-hint">{hint}</span>}</label>;
}
export const Text = ({ value, onValue, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: string; onValue(v: string): void }) =>
  <input className="input" autoComplete="off" {...p} value={value} onChange={(e) => onValue(e.target.value)} />;

/** Keeps exactly what the person typed, and reports the parsed value (null while it is not valid). */
function Parsed<T>({ value, onValue, parse, format, className, ...p }: Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & {
  value: T | null; onValue(v: T | null): void; parse(s: string): T | null; format(v: T): string;
}) {
  const [text, setText] = useState(value === null ? '' : format(value));
  const own = useRef(value);
  if (own.current !== value) { own.current = value; setText(value === null ? '' : format(value)); }
  return <input className={cx('input num', text !== '' && value === null && 'invalid', className)} inputMode="decimal" autoComplete="off" dir="ltr" {...p} value={text}
    onFocus={(e) => e.target.select()}
    onChange={(e) => { const v = e.target.value.trim() === '' ? null : parse(e.target.value); own.current = v; setText(e.target.value); onValue(v); }} />;
}
type ParsedProps<T> = Omit<InputHTMLAttributes<HTMLInputElement>, 'value'> & { value: T | null; onValue(v: T | null): void };
export const MoneyInput = (p: ParsedProps<number>) => <Parsed {...p} parse={parseEgp} format={(v) => String(v / 100)} />;
export const NumberInput = ({ whole = true, ...p }: ParsedProps<number> & { whole?: boolean }) =>
  <Parsed {...p} parse={(s) => { const n = parseNum(s); return n === null || (whole && !Number.isInteger(n)) ? null : n; }} format={String} />;
export const ExpiryInput = (p: ParsedProps<string>) => <Parsed placeholder="شهر/سنة" {...p} parse={parseExpiry} format={(v) => `${v.slice(5, 7)}/${v.slice(2, 4)}`} />;

export const Select = ({ value, onValue, options, ...p }: { value: string; onValue(v: string): void; options: [string, string][]; id?: string; 'aria-label'?: string; className?: string; disabled?: boolean }) =>
  <select {...p} className={cx('input', p.className)} value={value} onChange={(e) => onValue(e.target.value)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>;

export function Suggest({ options, ...p }: { options: string[]; value: string; onValue(v: string): void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value'>) {
  const id = useId();
  return <><Text list={id} {...p} /><datalist id={id}>{options.map((o) => <option key={o} value={o} />)}</datalist></>;
}

export const Check = ({ label, checked, onValue, disabled }: { label: string; checked: boolean; onValue(v: boolean): void; disabled?: boolean }) =>
  <label className="check"><input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onValue(e.target.checked)} /><span>{label}</span></label>;

export function Segments<T extends string>({ value, onValue, options, label }: { value: T; onValue(v: NoInfer<T>): void; options: [NoInfer<T>, ReactNode][]; label: string }) {
  return <div className="segments" role="group" aria-label={label}>{options.map(([v, l]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onValue(v)}>{l}</button>)}</div>;
}

// ---- the box, the strip and the pill ----
export function UnitIcon({ unit }: { unit: Unit }) {
  return <svg className="unit-icon" viewBox="0 0 20 20" aria-hidden="true">
    {unit === 'box' && <><path d="M2.5 6.5 10 3l7.5 3.5v7L10 17l-7.5-3.5z" /><path d="M2.5 6.5 10 10l7.5-3.5M10 10v7" /></>}
    {unit === 'strip' && <><rect x="5" y="2" width="10" height="16" rx="1.5" />{[5.5, 10, 14.5].map((y) => [8, 12].map((x) => <circle key={`${x}${y}`} cx={x} cy={y} r="1.1" />))}</>}
    {unit === 'pill' && <><circle cx="10" cy="10" r="6" /><path d="M5.8 14.2 14.2 5.8" /></>}
  </svg>;
}
export const UnitPicker = ({ pack, unit, onUnit }: { pack: Pack; unit: Unit; onUnit(u: Unit): void }) => {
  const units = unitsOf(pack);
  if (units.length === 1) return <span className="unit-only"><UnitIcon unit="box" />{UNIT_NAME.box}</span>;
  return <Segments label="الوحدة" value={unit} onValue={onUnit} options={units.map((u) => [u, <><UnitIcon unit={u} />{UNIT_NAME[u]}</>])} />;
};

/** The opened strip as it looks on the shelf: full pockets are left, empty ones are sold. */
export function StockView({ qty, pack }: { qty: number; pack: Pack }) {
  const q = splitQty(qty, pack);
  const open = pack.pills > 1 && pack.pills <= 14 && q.pill > 0;
  return <span className={cx('stock', qty <= 0 && 'none')}>
    <span>{qty <= 0 ? 'نفد' : qtyText(qty, pack)}</span>
    {open && <span className="blister" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${Math.ceil(pack.pills / 2)}, 6px)` }}>
      {Array.from({ length: pack.pills }, (_, i) => <i key={i} className={i < q.pill ? 'full' : ''} />)}
    </span>}
  </span>;
}

/** Quantity typed as boxes, strips and pills together; the value is the total in base units. */
export function QtyInput({ pack, value, onValue, autoFocus, id }: { pack: Pack; value: number | null; onValue(v: number | null): void; autoFocus?: boolean; id?: string }) {
  const units = unitsOf(pack);
  const [parts, setParts] = useState<Partial<Record<Unit, number | null>>>(() => (value === null ? {} : splitQty(value, pack)));
  const own = useRef(value);
  if (own.current !== value) { own.current = value; setParts(value === null ? {} : splitQty(value, pack)); }
  return <span className="qty-input">{units.map((u, i) => <span key={u}>
    <NumberInput id={i === 0 ? id : undefined} autoFocus={autoFocus && i === 0} aria-label={UNIT_NAME[u]} placeholder="0" value={parts[u] ?? null} onValue={(v) => {
      const next = { ...parts, [u]: v };
      const total = units.every((k) => next[k] === null || next[k] === undefined) ? null : units.reduce((a, k) => a + (next[k] ?? 0) * unitSize(k, pack), 0);
      own.current = total;
      setParts(next);
      onValue(total);
    }} /><small>{UNIT_NAME[u]}</small></span>)}</span>;
}

// ---- display ----
export const Money = ({ v, sign }: { v: number; sign?: boolean }) => <span className={cx('num', sign && v < 0 && 'neg')}>{sign && v > 0 ? '+' : ''}{egp(v)}</span>;
export function Expiry({ date }: { date: string | null }) {
  const now = today();
  const days = date ? (Date.parse(date) - Date.parse(now)) / 864e5 : Infinity;
  return <span className={cx('expiry', days < 0 ? 'bad' : days <= 90 && 'warn')}><span className="num">{expiryText(date)}</span>{days < 0 && ' منتهي'}</span>;
}
export const Tag = ({ kind = 'plain', children }: { kind?: 'plain' | 'good' | 'warn' | 'bad'; children: ReactNode }) => <span className={`tag tag-${kind}`}>{children}</span>;
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><strong>{title}</strong>{children && <div>{children}</div>}</div>;
export const PageHead = ({ title, children }: { title: string; children?: ReactNode }) => <header className="page-head"><h1>{title}</h1><div className="actions">{children}</div></header>;

export interface Column<T> { head: string; cell(row: T): ReactNode; num?: boolean; grow?: boolean }
export function Table<T extends { id: number | string }>({ rows, columns, onRow, empty, error }: { rows: T[] | undefined; columns: Column<NoInfer<T>>[]; onRow?(r: NoInfer<T>): void; empty: ReactNode; error?: string }) {
  if (error) return <Empty title={error} />;
  if (!rows) return <div className="loading" role="status">جارٍ التحميل</div>;
  if (!rows.length) return <>{empty}</>;
  return <div className="table-wrap"><table>
    <thead><tr>{columns.map((c) => <th key={c.head} className={cx(c.num && 'end', c.grow && 'grow')}>{c.head}</th>)}</tr></thead>
    <tbody>{rows.map((r) => <tr key={r.id} className={onRow && 'click'} tabIndex={onRow ? 0 : undefined} onClick={() => onRow?.(r)}
      onKeyDown={(e) => { if (onRow && e.key === 'Enter' && e.target === e.currentTarget) onRow(r); }}>
      {columns.map((c) => <td key={c.head} className={cx(c.num && 'end')}>{c.cell(r)}</td>)}</tr>)}</tbody>
  </table></div>;
}

/** The browser's own date box follows the Windows region and shows 12/05 for 5 December on US settings, so only its calendar is used. */
export function DateInput({ label, value, min, max, onValue }: { label: string; value: string; min?: string; max?: string; onValue(v: string): void }) {
  const picker = useRef<HTMLInputElement>(null);
  return <span className="date"><button type="button" className="input" aria-label={`${label} ${dateText(value)}`} onClick={() => picker.current?.showPicker()}><span className="num">{dateText(value)}</span><CalendarDays /></button>
    <input ref={picker} type="date" tabIndex={-1} aria-hidden="true" value={value} min={min} max={max} onChange={(e) => e.target.value && onValue(e.target.value)} /></span>;
}

// ---- dialogs ----
export function Modal({ title, children, onClose, footer, size = 'm' }: { title: string; children: ReactNode; onClose(): void; footer?: ReactNode; size?: 's' | 'm' | 'l' }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const id = useId();
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const el = box.current!;
    const items = () => [...el.querySelectorAll<HTMLElement>('button, input, select, textarea, [tabindex="0"]')].filter((n) => !(n as HTMLButtonElement).disabled);
    if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>('.modal-body input:not([type=checkbox]), .modal-body select, .modal-foot .btn-main') ?? items()[0])?.focus();
    const onKey = (e: KeyboardEvent) => {
      const all = document.querySelectorAll('.modal');
      if (all[all.length - 1] !== el) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); }
      if (e.key === 'Tab') {
        const list = items();
        const edge = e.shiftKey ? list[0] : list[list.length - 1];
        if (document.activeElement === edge || !el.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? list[list.length - 1] : list[0])?.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); 
      // Whoever closed the dialog may already have put the cursor where it belongs.
      if (before?.isConnected && (document.activeElement === document.body || el.contains(document.activeElement))) before.focus(); };
  }, []);
  return createPortal(<div className="overlay">
    <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-labelledby={id} ref={box}>
      <div className="modal-head"><h2 id={id}>{title}</h2><button type="button" className="icon-btn" aria-label="إغلاق" onClick={onClose}><X /></button></div>
      <div className="modal-body">{children}</div>
      {footer && <div className="modal-foot">{footer}</div>}
    </div>
  </div>, document.body);
}

/** A form in a dialog: Enter saves, and it closes only when saving worked. */
export function FormModal({ title, save, done, onClose, children, size, valid = true, label = 'حفظ', kind = 'main' }: {
  title: string; save(): Promise<unknown>; done?: string; onClose(): void; children: ReactNode; size?: 's' | 'm' | 'l'; valid?: boolean; label?: string; kind?: 'main' | 'danger';
}) {
  const [run, busy] = useAction();
  const id = useId();
  return <Modal title={title} onClose={onClose} size={size} footer={<>
    <Button kind={kind} type="submit" form={id} disabled={!valid || busy}>{label}</Button><Button onClick={onClose}>رجوع</Button></>}>
    <form id={id} onSubmit={async (e) => { e.preventDefault(); e.stopPropagation(); if (e.currentTarget.querySelector('.invalid')) return toast('صحح القيمة المكتوبة بالأحمر أولًا', true); if (valid && (await run(save, done))) onClose(); }}>{children}</form>
  </Modal>;
}

/** Barcode and Enter keep working for people who use the keyboard: arrows move, Enter picks. */
export function Picker<T extends { id: number }>({ rows, onPick, render, value, onValue, placeholder, autoFocus, onEnterText, inputRef, children }: {
  rows: T[] | undefined; onPick(r: T): void; render(r: T): ReactNode; value: string; onValue(v: string): void; placeholder: string; autoFocus?: boolean;
  onEnterText?(text: string): boolean; inputRef?: React.RefObject<HTMLInputElement | null>; children?: ReactNode;
}) {
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => setAt(0), [value]);
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }); }, [at]);
  const show = open && value.trim() !== '' && rows !== undefined;
  const pick = (r: T) => { onPick(r); onValue(''); setOpen(false); };
  return <div className="picker" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    <input ref={inputRef} className="input picker-input" role="combobox" aria-expanded={show} aria-label={placeholder} autoComplete="off" autoFocus={autoFocus} placeholder={placeholder} value={value}
      onFocus={() => setOpen(true)} onChange={(e) => { onValue(e.target.value); setOpen(true); }}
      onKeyDown={(e) => {
        if (value.trim() === '') return;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((n) => Math.max(0, Math.min((rows?.length ?? 1) - 1, n + (e.key === 'ArrowDown' ? 1 : -1)))); }
        else if (e.key === 'Enter') { e.preventDefault(); if (onEnterText?.(value.trim())) return; if (rows?.[at]) pick(rows[at]); }
        else if (e.key === 'Escape') { e.stopPropagation(); onValue(''); }
      }} />
    {show && <div className="picker-list">
      {rows.length > 0 && <ul ref={list} role="listbox">{rows.map((r, i) => <li key={r.id} role="option" aria-selected={i === at} onMouseDown={(e) => { e.preventDefault(); pick(r); }} onMouseMove={() => setAt(i)}>{render(r)}</li>)}</ul>}
      {children}
    </div>}
  </div>;
}
export const isDigits = (s: string) => /^\d{6,}$/.test(s);
