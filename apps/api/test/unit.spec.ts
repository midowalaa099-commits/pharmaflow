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
