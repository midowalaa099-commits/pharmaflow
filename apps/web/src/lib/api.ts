// Fetch wrapper: keeps the access token in memory only (never localStorage), refreshes it
// once on 401 using the httpOnly refresh cookie, and normalises API errors.

let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
let onAuthLost: (() => void) | null = null;

export const setAccessToken = (t: string | null) => { accessToken = t; };
export const setOnAuthLost = (fn: () => void) => { onAuthLost = fn; };

export class ApiError extends Error {
  constructor(public status: number, message: string, public body?: unknown) { super(message); }
}

type Query = Record<string, string | number | boolean | undefined | null>;

export function qs(query?: Query) {
  if (!query) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
}

async function refresh(): Promise<boolean> {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then(async (r) => {
      if (!r.ok) return false;
      setAccessToken((await r.json()).accessToken);
      return true;
    })
    .catch(() => false)
    .finally(() => { refreshing = null; });
  return refreshing;
}

export async function apiRaw(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const res = await fetch(`/api${path}`, { ...init, headers, credentials: 'same-origin' });
  if (res.status === 401 && retry && !path.startsWith('/auth/')) {
    if (await refresh()) return apiRaw(path, init, false);
    onAuthLost?.();
  }
  if (!res.ok) {
    let body: { message?: string | string[] } | undefined;
    try { body = await res.json(); } catch { /* non-JSON */ }
    const msg = Array.isArray(body?.message) ? body!.message.join('، ') : body?.message ?? res.statusText;
    throw new ApiError(res.status, msg, body);
  }
  return res;
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown; query?: Query } = {}): Promise<T> {
  const res = await apiRaw(path + qs(opts.query), {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    body: opts.body instanceof FormData ? opts.body : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 204) return undefined as T;
  return res.json();
}

/** Downloads a CSV export through the authenticated client. */
export async function downloadCsv(path: string, query: Query, filename: string) {
  const res = await apiRaw(path + qs({ ...query, format: 'csv' }));
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

export { refresh as refreshSession };
