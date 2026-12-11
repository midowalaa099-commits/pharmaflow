import { api, ApiError, setAccessToken, setOnAuthLost } from '@/lib/api';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

afterEach(() => { vi.restoreAllMocks(); setAccessToken(null); });

it('sends the bearer token and refreshes once on 401', async () => {
  setAccessToken('old');
  const calls: { url: string; auth: string | null }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, auth: new Headers(init.headers).get('Authorization') });
    if (url === '/api/auth/refresh') return json(200, { accessToken: 'new' });
    return new Headers(init.headers).get('Authorization') === 'Bearer new' ? json(200, { ok: true }) : json(401, { message: 'expired' });
  }));
  await expect(api('/products')).resolves.toEqual({ ok: true });
  expect(calls.map((c) => c.url)).toEqual(['/api/products', '/api/auth/refresh', '/api/products']);
  expect(calls[2].auth).toBe('Bearer new');
});

it('reports lost auth when refresh fails and surfaces the API message', async () => {
  const lost = vi.fn();
  setOnAuthLost(lost);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (url === '/api/auth/refresh' ? json(401, {}) : json(401, { message: 'Unauthorized' }))));
  const err = (await api('/sales').catch((e: unknown) => e)) as ApiError;
  expect(err).toBeInstanceOf(ApiError);
  expect(err.status).toBe(401);
  expect(lost).toHaveBeenCalledTimes(1);
});

it('joins validation messages and encodes query strings', async () => {
  const f = vi.fn(async () => json(400, { message: ['quantity must be positive', 'reason too short'] }));
  vi.stubGlobal('fetch', f);
  const err = (await api('/returns', { body: {}, query: { page: 2, search: 'a b', empty: '' } }).catch((e: unknown) => e)) as ApiError;
  expect(err.message).toBe('quantity must be positive، reason too short');
  expect((f.mock.calls[0] as unknown as [string])[0]).toBe('/api/returns?page=2&search=a+b');
});
