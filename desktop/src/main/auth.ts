import { randomBytes } from 'node:crypto';
import { type Perm, PERMS, ROLES, type SessionUser } from '../shared/access';
import { checkPassword, type Core, DEFAULT_SETTINGS, fail, hashPassword, oneOf, opt, type SettingKey, str } from './core';

interface UserRow { id: number; name: string; password: string; role: string; perms: string; active: number }
const EDITABLE: SettingKey[] = [
  'pharmacy_name', 'phone', 'address', 'receipt_footer', 'receipt_width', 'receipt_printer', 'auto_print', 'label_printer', 'label_width', 'label_height',
  'max_discount', 'purchase_discount', 'expiry_days', 'backup_dir',
];
const NUMBERS: Partial<Record<SettingKey, [number, number]>> = {
  receipt_width: [48, 80], label_width: [20, 100], label_height: [10, 100], max_discount: [0, 100], purchase_discount: [0, 100], expiry_days: [1, 1000],
};

export const auth = (x: Core) => {
  const failures = new Map<number, { count: number; until: number }>();
  const session = (u: UserRow): SessionUser => ({ id: u.id, name: u.name, role: u.role, perms: JSON.parse(u.perms) });
  const password = (v: unknown) => {
    const s = typeof v === 'string' ? v : '';
    return s.length >= 4 && s.length <= 100 ? s : fail('كلمة المرور 4 حروف أو أرقام على الأقل');
  };
  /** Shown once, so a forgotten owner password does not mean losing the pharmacy's records. */
  function newRecoveryCode() {
    const code = randomBytes(6).toString('hex').toUpperCase().match(/.{4}/g)!.join('-');
    x.setSetting('recovery', hashPassword(code));
    return code;
  }

  return {
    'app.state': () => ({
      ready: !!x.get('SELECT 1 FROM users'),
      pharmacy: x.setting('pharmacy_name'),
      users: x.all<{ id: number; name: string; role: string }>('SELECT id, name, role FROM users WHERE active = 1 ORDER BY id'),
      user: x.user,
    }),
    'app.setup': (i: { pharmacy: string; phone?: string; address?: string; owner: string; password: string }) => {
      if (x.get('SELECT 1 FROM users')) fail('تم إعداد البرنامج من قبل');
      x.setSetting('pharmacy_name', str(i.pharmacy, 'اسم الصيدلية', 80));
      x.setSetting('phone', opt(i.phone, 'التليفون', 60) ?? '');
      x.setSetting('address', opt(i.address, 'العنوان') ?? '');
      const id = x.insert('users', { name: str(i.owner, 'اسم المستخدم', 60), password: hashPassword(password(i.password)), role: 'owner', perms: JSON.stringify(ROLES.owner.perms), created_at: x.now() });
      x.user = session(x.get<UserRow>('SELECT * FROM users WHERE id = ?', id)!);
      return { recovery: newRecoveryCode() };
    },
    'auth.login': (i: { id: number; password: string }): SessionUser => {
      const f = failures.get(i.id);
      const now = Date.now();
      if (f && f.until > now) fail(`محاولات كثيرة. انتظر ${Math.ceil((f.until - now) / 1000)} ثانية`);
      const u = x.get<UserRow>('SELECT * FROM users WHERE id = ? AND active = 1', i.id) ?? fail('المستخدم غير موجود');
      if (!checkPassword(i.password, u.password)) {
        const count = (f?.count ?? 0) + 1;
        failures.set(i.id, { count, until: count % 5 === 0 ? now + 30000 : 0 });
        fail('كلمة المرور غير صحيحة');
      }
      failures.delete(i.id);
      return (x.user = session(u));
    },
    'auth.logout': () => { x.user = null; },
    'auth.recover': (i: { code: string; password: string }) => {
      const f = failures.get(0);
      if (f && f.until > Date.now()) fail('محاولات كثيرة. انتظر نصف دقيقة');
      const stored = x.setting('recovery');
      const code = String(i.code ?? '').toUpperCase().replace(/[^0-9A-F]/g, '').match(/.{4}/g)?.join('-') ?? '';
      if (!stored || !checkPassword(code, stored)) {
        failures.set(0, { count: 1, until: Date.now() + 30000 });
        fail('كود الاسترجاع غير صحيح');
      }
      const owner = x.get<UserRow>("SELECT * FROM users WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1") ?? fail('لا يوجد مالك');
      x.run('UPDATE users SET password = ? WHERE id = ?', hashPassword(password(i.password)), owner.id);
      failures.delete(owner.id);
      x.user = session(owner);
      x.audit('استرجاع كلمة مرور المالك', owner.name);
      return { recovery: newRecoveryCode() };
    },
    'auth.password': (i: { old: string; password: string }) => {
      const u = x.get<UserRow>('SELECT * FROM users WHERE id = ?', x.me())!;
      if (!checkPassword(i.old, u.password)) fail('كلمة المرور الحالية غير صحيحة');
      x.run('UPDATE users SET password = ? WHERE id = ?', hashPassword(password(i.password)), u.id);
    },

    'users.list': () => {
      x.need('admin');
      return x.all<UserRow>('SELECT * FROM users ORDER BY active DESC, id').map((u) => ({ id: u.id, name: u.name, role: u.role, active: !!u.active, perms: JSON.parse(u.perms) as Perm[] }));
    },
    'users.save': (i: { id?: number; name: string; role: string; perms: Perm[]; password?: string; active: boolean }) => {
      x.need('admin');
      const name = str(i.name, 'اسم المستخدم', 60);
      const role = oneOf(i.role, Object.keys(ROLES), 'الوظيفة');
      const perms = JSON.stringify(role === 'owner' ? ROLES.owner.perms : i.perms.map((p) => oneOf(p, Object.keys(PERMS), 'الصلاحية')));
      if (x.get('SELECT 1 FROM users WHERE name = ? AND id <> ?', name, i.id ?? 0)) fail('يوجد مستخدم بنفس الاسم');
      const isOwner = x.user!.role === 'owner';
      if (i.id) {
        const u = x.get<UserRow>('SELECT * FROM users WHERE id = ?', i.id) ?? fail('المستخدم غير موجود');
        if ((u.role === 'owner' || role === 'owner') && !isOwner) fail('صاحب الصيدلية فقط يعدل هذا المستخدم');
        if (u.role === 'owner' && (role !== 'owner' || !i.active) && x.all("SELECT id FROM users WHERE role = 'owner' AND active = 1").length < 2) fail('يجب أن يبقى مالك واحد على الأقل');
        x.run('UPDATE users SET name = ?, role = ?, perms = ?, active = ? WHERE id = ?', name, role, perms, i.active ? 1 : 0, u.id);
        if (i.password) x.run('UPDATE users SET password = ? WHERE id = ?', hashPassword(password(i.password)), u.id);
        if (u.id === x.user!.id) x.user = i.active ? { id: u.id, name, role, perms: JSON.parse(perms) } : null;
      } else {
        if (role === 'owner' && !isOwner) fail('صاحب الصيدلية فقط يضيف مالكًا آخر');
        x.insert('users', { name, role, perms, password: hashPassword(password(i.password)), created_at: x.now() });
      }
      x.audit('حفظ مستخدم', name);
    },

    'settings.get': () => {
      x.me();
      return Object.fromEntries(EDITABLE.map((k) => [k, x.setting(k)])) as Record<SettingKey, string>;
    },
    'settings.save': (i: Partial<Record<SettingKey, string>>) => {
      x.need('admin');
      for (const [k, v] of Object.entries(i) as [SettingKey, string][]) {
        oneOf(k, EDITABLE, 'الإعداد');
        if (typeof v !== 'string' || v.length > 400) fail('قيمة غير صحيحة');
        const range = NUMBERS[k];
        if (range && !(v.trim() !== '' && Number(v) >= range[0] && Number(v) <= range[1])) fail(`القيمة يجب أن تكون بين ${range[0]} و ${range[1]}`);
        if (k === 'pharmacy_name') str(v, 'اسم الصيدلية', 80);
        if (v === DEFAULT_SETTINGS[k]) x.run('DELETE FROM settings WHERE key = ?', k);
        else x.setSetting(k, v);
      }
    },
    'audit.list': () => {
      x.need('admin');
      return x.all<{ id: number; at: string; user: string | null; action: string; detail: string | null }>(
        'SELECT a.id, a.at, u.name user, a.action, a.detail FROM audit a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 500');
    },

    // Half-typed invoices survive a power cut.
    'drafts.get': (i: { key: string }) => {
      x.me();
      const r = x.get<{ json: string }>('SELECT json FROM drafts WHERE key = ?', i.key);
      return r ? (JSON.parse(r.json) as unknown) : null;
    },
    'drafts.set': (i: { key: string; value: unknown }) => {
      x.me();
      if (i.value === null) x.run('DELETE FROM drafts WHERE key = ?', i.key);
      else x.run('INSERT INTO drafts VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET json = excluded.json', str(i.key, 'key', 40), JSON.stringify(i.value));
    },
  };
};
