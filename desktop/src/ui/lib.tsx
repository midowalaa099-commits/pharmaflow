import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Api, Reply } from '../main/api';
import type { Native } from '../main/native';
import type { Perm, SessionUser } from '../shared/access';

declare global {
  interface Window { bridge: { api(name: string, input: unknown): Promise<Reply>; native(name: string, input: unknown): Promise<Reply> } }
}

async function unwrap(reply: Promise<Reply>) {
  const r = await reply;
  if (!r.ok) throw new Error(r.error);
  return r.data;
}
const proxy = (via: 'api' | 'native') => new Proxy({}, { get: (_t, name: string) => (input?: unknown) => unwrap(window.bridge[via](name, input)) });
export const api = proxy('api') as Api;
export const native = proxy('native') as Native;

// ---- messages ----
export interface Toast { id: number; text: string; bad: boolean }
let toasts: Toast[] = [];
const toastListeners = new Set<() => void>();
const setToasts = (t: Toast[]) => { toasts = t; toastListeners.forEach((f) => f()); };
export function toast(text: string, bad = false) {
  const id = Math.random();
  setToasts([{ id, text, bad }]);
  setTimeout(() => dismiss(id), bad ? 7000 : 3000);
}
export const dismiss = (id: number) => setToasts(toasts.filter((t) => t.id !== id));
export function useToasts() {
  const [, set] = useState(0);
  useEffect(() => { const f = () => set((n) => n + 1); toastListeners.add(f); return () => { toastListeners.delete(f); }; }, []);
  return toasts;
}
export const problem = (e: unknown) => toast(e instanceof Error ? e.message : String(e), true);

// ---- data ----
const changeListeners = new Set<() => void>();
/** Anything on screen may show what was just changed, so every visible query reloads. */
export const changed = () => changeListeners.forEach((f) => f());

type Input<K extends keyof Api> = Parameters<Api[K]> extends [] ? Record<string, never> : Parameters<Api[K]>[0];
export function useApi<K extends keyof Api>(name: K, input: Input<K> | null, delay = 0) {
  const [state, setState] = useState<{ key: string; data?: Awaited<ReturnType<Api[K]>>; error?: string }>({ key: '' });
  const key = input === null ? '' : JSON.stringify(input ?? {});
  const latest = useRef(0);
  const load = useCallback(async () => {
    const turn = ++latest.current;
    if (!key) return setState({ key: '' });
    try {
      const data = (await (api[name] as (i: unknown) => Promise<unknown>)(JSON.parse(key))) as Awaited<ReturnType<Api[K]>>;
      if (turn === latest.current) setState({ key, data });
    } catch (e) {
      if (turn === latest.current) setState({ key, error: (e as Error).message });
    }
  }, [name, key]);
  useEffect(() => {
    const t = setTimeout(load, delay);
    changeListeners.add(load);
    return () => { clearTimeout(t); changeListeners.delete(load); latest.current++; };
  }, [load, delay]);
  return { data: state.data, error: state.error, loading: state.key !== key, reload: load };
}

/** Wraps a button action: blocks a second click, shows the error, and refreshes the screen. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const run = useCallback(async (work: () => Promise<unknown>, done?: string) => {
    if (lock.current) return false;
    lock.current = true;
    setBusy(true);
    try {
      await work();
      if (done) toast(done);
      changed();
      return true;
    } catch (e) {
      problem(e);
      return false;
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  return [run, busy] as const;
}

export const newKey = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Local value that is also kept in the database, so closing the program or a power cut loses nothing. */
export function useDraft<T>(key: string, initial: T) {
  const [value, setValue] = useState<T>(initial);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    api['drafts.get']({ key }).then((v) => { if (live) { if (v) setValue(v as T); setReady(true); } }, () => live && setReady(true));
    return () => { live = false; };
  }, [key]);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => api['drafts.set']({ key, value }).catch(problem), 250);
    return () => clearTimeout(t);
  }, [key, value, ready]);
  return [value, setValue, ready] as const;
}

// ---- session and navigation ----
export type Page = 'home' | 'pos' | 'sales' | 'delivery' | 'products' | 'stock' | 'shortages' | 'purchases' | 'customers' | 'suppliers' | 'cash' | 'reports' | 'settings';
export interface Session { user: SessionUser; pharmacy: string; page: Page; arg?: string; go(page: Page, arg?: string): void; logout(): void }
export const SessionContext = createContext<Session>(null as never);
export const useSession = () => useContext(SessionContext);
export const useCan = () => { const { user } = useSession(); return (p: Perm) => user.perms.includes(p); };

// ---- dates ----
const pad = (n: number) => String(n).padStart(2, '0');
export const dayOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => dayOf(new Date());
export const daysAgo = (n: number) => { const d = new Date(); return dayOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n)); };
export const monthStart = () => today().slice(0, 8) + '01';
export const dateText = (s: string) => s.slice(0, 10).split('-').reverse().join('/');
export const timeText = (s: string) => {
  const h = Number(s.slice(11, 13));
  return `${h % 12 || 12}:${s.slice(14, 16)} ${h < 12 ? 'ص' : 'م'}`;
};
export const whenText = (s: string) => (s.slice(0, 10) === today() ? timeText(s) : `${dateText(s)} ${timeText(s)}`);
