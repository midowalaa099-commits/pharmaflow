import { accounts } from './accounts';
import { auth } from './auth';
import { catalog } from './catalog';
import { Core, UserError } from './core';
import type { DB } from './db';
import { reports } from './reports';
import { sales } from './sales';

const handlers = (x: Core) => ({ ...auth(x), ...catalog(x), ...sales(x), ...accounts(x), ...reports(x) });
type Handlers = ReturnType<typeof handlers>;

/** Handlers anyone may call before logging in. Everything else needs a session, and checks its own permission on top. */
const PUBLIC = new Set(['app.state', 'app.setup', 'auth.login', 'auth.logout', 'auth.recover']);

export type Api = { [K in keyof Handlers]: (...a: Parameters<Handlers[K]>) => Promise<ReturnType<Handlers[K]>> };
export type Reply = { ok: true; data: unknown } | { ok: false; error: string };

export function createApi(db: DB, clock?: () => Date, log: (e: unknown) => void = console.error) {
  const x = new Core(db, clock);
  const table = handlers(x) as unknown as Record<string, (i: unknown) => unknown>;
  return {
    core: x,
    /** Every call is one transaction: it happens completely, or not at all. */
    call(name: string, input: unknown): Reply {
      const before = x.user;
      try {
        const fn = Object.prototype.hasOwnProperty.call(table, name) ? table[name] : undefined;
        if (!fn) throw new Error(`Unknown call: ${name}`);
        if (!PUBLIC.has(name) && !x.user) throw new UserError('سجل الدخول أولًا');
        return { ok: true, data: db.transaction(() => fn(input ?? {}))() ?? null };
      } catch (e) {
        x.user = before;
        if (e instanceof UserError) return { ok: false, error: e.message };
        log(e);
        return { ok: false, error: 'حدث خطأ غير متوقع ولم يتم حفظ شيء. أعد المحاولة' };
      }
    },
  };
}
