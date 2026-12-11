import { changeDue, discountFromPercent, isMoney, purchasePreview } from '@/lib/calc';

describe('purchasePreview', () => {
  it('computes line totals, subtotal and total with discount', () => {
    const p = purchasePreview([{ quantity: '3', unitCost: '10.10' }, { quantity: '2', unitCost: '0.335' }], '5', '20');
    expect(p.lineTotals).toEqual([30.3, 0.67]);
    expect(p.subtotal).toBe(30.97);
    expect(p.total).toBe(25.97);
    expect(p.discountTooHigh).toBe(false);
    expect(p.paidTooHigh).toBe(false);
  });
  it('flags a discount above the subtotal and an overpayment', () => {
    const p = purchasePreview([{ quantity: '1', unitCost: '10' }], '11', '0');
    expect(p.discountTooHigh).toBe(true);
    expect(p.total).toBe(0);
    expect(purchasePreview([{ quantity: '1', unitCost: '10' }], '0', '10.01').paidTooHigh).toBe(true);
  });
});

describe('changeDue', () => {
  it('returns change, zero for empty input, and null when short', () => {
    expect(changeDue(47.5, '50')).toBe(2.5);
    expect(changeDue(47.5, '')).toBe(0);
    expect(changeDue(47.5, '40')).toBeNull();
    expect(changeDue(47.5, 'abc')).toBeNull();
  });
});

describe('money helpers', () => {
  it('accepts at most two decimals', () => {
    expect(isMoney('12')).toBe(true);
    expect(isMoney('12.34')).toBe(true);
    expect(isMoney('12.345')).toBe(false);
    expect(isMoney('-1')).toBe(false);
    expect(discountFromPercent(199.99, 10)).toBe(20);
  });
});
