import { parseCsv, toCsv } from '../src/common/csv';
import { addDays, startOfDayInTz, todayInTz } from '../src/common/dates';
import { purchaseTotals } from '../src/purchases/purchases.module';

describe('pure helpers', () => {
  it('CSV round-trips quotes, commas, newlines and blocks formula injection', () => {
    const rows = [{ a: 'x, "y"', b: 'line1\nline2', c: '=HYPERLINK("evil")' }];
    const text = toCsv(rows);
    expect(text).toContain(`'=HYPERLINK`);
    expect(parseCsv(text)).toEqual([{ a: 'x, "y"', b: 'line1\nline2', c: `'=HYPERLINK("evil")` }]);
  });

  it('computes local day boundaries in the pharmacy timezone', () => {
    expect(startOfDayInTz('2026-07-01', 'Africa/Cairo').toISOString()).toBe('2026-06-30T21:00:00.000Z'); // UTC+3 (DST)
    expect(startOfDayInTz('2026-01-15', 'Africa/Cairo').toISOString()).toBe('2026-01-14T22:00:00.000Z'); // UTC+2
    expect(todayInTz('Africa/Cairo', new Date('2026-01-14T22:30:00Z'))).toBe('2026-01-15');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('purchase totals use exact decimal arithmetic', () => {
    const t = purchaseTotals({ items: [{ unitCost: 0.1, quantity: 3 } as never, { unitCost: 0.2, quantity: 1 } as never], discount: 0.05 });
    expect(t.subtotal.toFixed(2)).toBe('0.50');
    expect(t.total.toFixed(2)).toBe('0.45');
    expect(() => purchaseTotals({ items: [{ unitCost: 1, quantity: 1 } as never], discount: 2 })).toThrow();
  });
});

describe('config', () => {
  const load = () => { let c!: typeof import('../src/config'); jest.isolateModules(() => { c = require('../src/config'); }); return c.config; };
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; });
  it('rejects the placeholder JWT secret in production only', () => {
    process.env.JWT_ACCESS_SECRET = 'change-me-access-secret-at-least-32-chars';
    process.env.NODE_ENV = 'production';
    expect(() => load()()).toThrow(/placeholder secret/);
    process.env.NODE_ENV = 'development';
    expect(load()().JWT_ACCESS_SECRET).toContain('change-me');
    process.env.NODE_ENV = 'production';
    process.env.JWT_ACCESS_SECRET = 'x'.repeat(40);
    expect(load()().NODE_ENV).toBe('production');
  });
});

describe('clientIp', () => {
  const load = () => { let m!: typeof import('../src/common/client-ip'); jest.isolateModules(() => { m = require('../src/common/client-ip'); }); return m.clientIp; };
  const env = { ...process.env };
  afterEach(() => { process.env = { ...env }; });
  const secret = 's'.repeat(40);
  it('trusts the forwarded IP only with the right proxy secret', () => {
    process.env.PROXY_SHARED_SECRET = secret;
    const clientIp = load();
    const req = (h: Record<string, string>) => ({ ip: '10.0.0.1', headers: h });
    expect(clientIp(req({ 'x-pf-proxy-secret': secret, 'x-pf-client-ip': '203.0.113.7' }))).toBe('203.0.113.7');
    expect(clientIp(req({ 'x-pf-proxy-secret': 'wrong'.padEnd(40, 'x'), 'x-pf-client-ip': '203.0.113.7' }))).toBe('10.0.0.1');
    expect(clientIp(req({ 'x-pf-client-ip': '203.0.113.7' }))).toBe('10.0.0.1');
    expect(clientIp(req({ 'x-pf-proxy-secret': secret, 'x-pf-client-ip': 'not-an-ip' }))).toBe('10.0.0.1');
  });
  it('ignores the header when no secret is configured', () => {
    delete process.env.PROXY_SHARED_SECRET;
    expect(load()({ ip: '10.0.0.1', headers: { 'x-pf-proxy-secret': '', 'x-pf-client-ip': '203.0.113.7' } })).toBe('10.0.0.1');
  });
});
