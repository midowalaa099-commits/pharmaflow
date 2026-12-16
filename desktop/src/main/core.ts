import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Account, Perm, SessionUser } from '../shared/access';
import type { DB } from './db';

/** A message meant for the person at the counter. Any other error is logged and shown as a generic failure. */
export class UserError extends Error {}
export const fail = (message: string): never => { throw new UserError(message); };

const pad = (n: number) => String(n).padStart(2, '0');
export const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const stamp = (d: Date) => `${day(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

// ---- input checks ----
export function int(v: unknown, label: string, min = 0, max = 1e11): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) return fail(`${label}: القيمة غير صحيحة`);
  return v;
}
export function str(v: unknown, label: string, max = 200): string {
  const s = typeof v === 'string' ? v.trim() : '';
  if (!s) return fail(`${label}: مطلوب`);
  if (s.length > max) return fail(`${label}: النص طويل جدًا`);
  return s;
}
export const opt = (v: unknown, label: string, max = 300): string | null => (v === undefined || v === null || v === '' || (typeof v === 'string' && !v.trim()) ? null : str(v, label, max));
export function date(v: unknown, label: string): string {
  const s = typeof v === 'string' ? v : '';
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(s) && day(new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8)))) === s;
  return ok ? s : fail(`${label}: التاريخ غير صحيح`);
}
export function oneOf<T extends string>(v: unknown, options: readonly T[], label: string): T {
  return options.includes(v as T) ? (v as T) : fail(`${label}: اختيار غير صحيح`);
}
export function list<T>(v: T[], label: string, max = 500): T[] {
  return Array.isArray(v) && v.length > 0 && v.length <= max ? v : fail(`${label}: أضف صنفًا واحدًا على الأقل`);
}

// ---- passwords ----
export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(password, salt, 32).toString('hex')}`;
}
export function checkPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(scryptSync(String(password), Buffer.from(salt, 'hex'), 32), Buffer.from(hash, 'hex'));
}

export const DEFAULT_SETTINGS = {
  pharmacy_name: '', phone: '', address: '', receipt_footer: 'نتمنى لكم الشفاء العاجل',
  receipt_width: '80', receipt_printer: '', auto_print: '0', label_printer: '', label_width: '38', label_height: '25',
  max_discount: '10', purchase_discount: '20', expiry_days: '90', backup_dir: '', recovery: '', last_backup: '', last_external_backup: '',
};
export type SettingKey = keyof typeof DEFAULT_SETTINGS;

/** What every service needs: the database, the clock, who is logged in, and the few writes that must always go together. */
export class Core {
  user: SessionUser | null = null;
  constructor(readonly db: DB, readonly clock: () => Date = () => new Date()) {}

  now = () => stamp(this.clock());
  today = () => day(this.clock());
  me = () => this.user?.id ?? fail('سجل الدخول أولًا');
  can = (p: Perm) => !!this.user?.perms.includes(p);
  need(p: Perm) { if (!this.can(p)) fail('ليس لديك صلاحية لهذا الإجراء'); }

  all = <T>(sql: string, ...args: unknown[]) => this.db.prepare(sql).all(...args) as T[];
  get = <T>(sql: string, ...args: unknown[]) => this.db.prepare(sql).get(...args) as T | undefined;
  run = (sql: string, ...args: unknown[]) => this.db.prepare(sql).run(...args);
  insert(table: string, row: Record<string, unknown>): number {
    const keys = Object.keys(row);
    const r = this.db.prepare(`INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...Object.values(row));
    return Number(r.lastInsertRowid);
  }

  setting = (key: SettingKey) => this.get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)?.value ?? DEFAULT_SETTINGS[key];
  setSetting = (key: SettingKey, value: string) =>
    this.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, value);
  audit = (action: string, detail: string) => this.insert('audit', { at: this.now(), user_id: this.user?.id ?? null, action, detail });

  shiftId = () => this.get<{ id: number }>('SELECT id FROM shifts WHERE closed_at IS NULL')?.id ?? fail('افتح الوردية أولًا من شاشة البيع');

  cash(account: Account, type: string, amount: number, extra: { ref_id?: number; note?: string | null; category?: string } = {}) {
    if (amount === 0) return;
    this.insert('cash', { at: this.now(), account, type, amount, shift_id: account === 'drawer' ? this.shiftId() : null, user_id: this.me(), ...extra });
  }
  ledger(partyId: number, type: string, amount: number, refId: number | null = null, note: string | null = null) {
    if (amount === 0) return;
    this.insert('ledger', { party_id: partyId, at: this.now(), type, amount, ref_id: refId, note, user_id: this.me() });
  }
  party(id: unknown, kind: 'customer' | 'supplier') {
    return this.get<Party>('SELECT * FROM parties WHERE id = ? AND kind = ? AND archived = 0', id, kind)
      ?? fail(kind === 'customer' ? 'العميل غير موجود' : 'المورد غير موجود');
  }
  balance = (partyId: number) => this.get<{ b: number }>('SELECT COALESCE(SUM(amount), 0) b FROM ledger WHERE party_id = ?', partyId)!.b;

  /** The only place that changes a batch quantity, so the movement history always adds up to the stock. */
  move(batchId: number, delta: number, type: string, extra: { ref_id?: number; note?: string | null; cost?: number } = {}) {
    if (delta === 0) return 0;
    const changed = this.run('UPDATE batches SET qty = qty + ? WHERE id = ? AND qty + ? >= 0', delta, batchId, delta).changes;
    if (!changed) fail('الكمية غير كافية في المخزون');
    const b = this.get<{ product_id: number; qty: number; box_cost: number; units: number }>(
      'SELECT b.product_id, b.qty, b.box_cost, p.strips * p.pills units FROM batches b JOIN products p ON p.id = b.product_id WHERE b.id = ?', batchId)!;
    const cost = extra.cost ?? Math.round((delta * b.box_cost) / b.units);
    this.insert('movements', {
      at: this.now(), product_id: b.product_id, batch_id: batchId, type, qty: delta, balance: b.qty, cost,
      ref_id: extra.ref_id ?? null, note: extra.note ?? null, user_id: this.me(),
    });
    return cost;
  }
}

export interface Party {
  id: number; kind: string; name: string; phone: string | null; address: string | null; note: string | null; credit_limit: number | null;
}
export interface Product {
  id: number; name: string; name_ar: string | null; ingredient: string | null; category: string | null; shelf: string | null;
  strips: number; pills: number; box_price: number; min_boxes: number; controlled: number; archived: number;
}
export interface Batch {
  id: number; product_id: number; expiry: string | null; lot: string | null; qty: number; box_cost: number; box_price: number; supplier_id: number | null;
}
