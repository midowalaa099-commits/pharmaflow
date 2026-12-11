import { INestApplication } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { api, bootApp, day, makeProduct, makeSupplier, makeTenant, receive, Tenant } from './helpers';

describe('Products, purchases, inventory, FEFO, sales and returns', () => {
  let app: INestApplication, prisma: PrismaService, t: Tenant, supplier: { id: string };
  const owner = () => api(app, t.tokens.OWNER);
  const stockOf = async (productId: string) => (await owner().get(`/products/${productId}`).expect(200)).body.stock as number;
  const batchQty = async (productId: string, batchNumber: string) => (await prisma.inventoryBatch.findFirstOrThrow({ where: { productId, batchNumber } })).quantity;

  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    t = await makeTenant(app, prisma);
    supplier = await makeSupplier(app, t.tokens.OWNER);
  });
  afterAll(() => app.close());

  describe('product CRUD', () => {
    it('creates, reads, updates, searches and archives', async () => {
      const p = await makeProduct(app, t.tokens.OWNER, { nameAr: 'بنادول اختبار', barcode: '999000111' });
      expect((await owner().get(`/products/${p.id}`).expect(200)).body.nameAr).toBe('بنادول اختبار');
      await owner().patch(`/products/${p.id}`, { sellingPrice: 19.5 }).expect(200);
      expect((await owner().get(`/products/${p.id}`)).body.sellingPrice).toBe('19.5');
      expect((await owner().get('/products?search=بنادول')).body.items).toHaveLength(1);
      expect((await owner().get('/products?barcode=999000111')).body.items).toHaveLength(1);
      await owner().post(`/products/${p.id}/archive`).expect(201);
      expect((await owner().get('/products?search=بنادول')).body.items).toHaveLength(0);
      expect((await owner().get('/products?status=archived&search=بنادول')).body.items).toHaveLength(1);
    });

    it('rejects duplicate SKUs and invalid prices', async () => {
      const p = await makeProduct(app, t.tokens.OWNER);
      await owner().post('/products', { nameAr: 'dup', sku: p.sku, purchasePrice: 1, sellingPrice: 2 }).expect(409);
      await owner().post('/products', { nameAr: 'bad', sku: 'bad-1', purchasePrice: -1, sellingPrice: 2 }).expect(400);
      await owner().post('/products', { nameAr: 'bad', sku: 'bad-2', purchasePrice: 1.234, sellingPrice: 2 }).expect(400);
    });

    it('imports CSV atomically and reports row errors', async () => {
      const bad = 'sku,nameAr,purchasePrice,sellingPrice\nCSV-1,أ,1,2\nCSV-2,,1,abc\n';
      const r = await owner().upload('/products/import').attach('file', Buffer.from(bad), 'p.csv').expect(400);
      expect(r.body.errors.length).toBeGreaterThan(0);
      expect(await prisma.product.count({ where: { pharmacyId: t.pharmacyId, sku: 'CSV-1' } })).toBe(0);
      const good = '﻿sku,nameAr,category,purchasePrice,sellingPrice,minStockLevel\nCSV-1,"دواء, أ",فئة جديدة,1.50,2.25,3\n';
      expect((await owner().upload('/products/import').attach('file', Buffer.from(good), 'p.csv').expect(201)).body).toEqual({ created: 1, updated: 0 });
      const exp = await owner().get('/products/export').expect(200);
      expect(exp.headers['content-type']).toContain('text/csv');
      expect(exp.text).toContain('"دواء, أ"');
    });
  });

  describe('purchases', () => {
    it('a draft does not change stock; confirming creates batches, movements and supplier balance', async () => {
      const p = await makeProduct(app, t.tokens.OWNER);
      const draft = (await owner().post('/purchases', { supplierId: supplier.id, discount: 5, paidAmount: 20, items: [
        { productId: p.id, batchNumber: 'P1', expiryDate: day(100), quantity: 10, unitCost: 4.5 },
        { productId: p.id, batchNumber: 'P2', expiryDate: day(300), quantity: 5, unitCost: 5 },
      ] }).expect(201)).body;
      expect(draft.subtotal).toBe('70'); // 10×4.5 + 5×5
      expect(draft.total).toBe('65');
      expect(await stockOf(p.id)).toBe(0);
      const before = (await owner().get(`/suppliers/${supplier.id}`)).body.balance;
      await owner().post(`/purchases/${draft.id}/confirm`).expect(201);
      expect(await stockOf(p.id)).toBe(15);
      const after = (await owner().get(`/suppliers/${supplier.id}`)).body.balance;
      expect(Number(after) - Number(before)).toBeCloseTo(45); // 65 total − 20 paid
      const moves = await prisma.stockMovement.findMany({ where: { productId: p.id } });
      expect(moves.map((m) => [m.type, m.quantity]).sort()).toEqual([['PURCHASE', 10], ['PURCHASE', 5]].sort());
      // Confirming twice is rejected and does not double the stock.
      await owner().post(`/purchases/${draft.id}/confirm`).expect(409);
      await owner().put(`/purchases/${draft.id}`, { supplierId: supplier.id, items: [{ productId: p.id, batchNumber: 'P9', expiryDate: day(10), quantity: 1, unitCost: 1 }] }).expect(409);
      expect(await stockOf(p.id)).toBe(15);
    });

    it('refuses to receive already-expired batches', async () => {
      const p = await makeProduct(app, t.tokens.OWNER);
      const d = (await owner().post('/purchases', { supplierId: supplier.id, items: [{ productId: p.id, batchNumber: 'EXP', expiryDate: day(-1), quantity: 5, unitCost: 1 }] }).expect(201)).body;
      await owner().post(`/purchases/${d.id}/confirm`).expect(400);
      expect(await stockOf(p.id)).toBe(0);
      expect((await owner().get(`/purchases/${d.id}`)).body.status).toBe('DRAFT');
    });

    it('records supplier payments and rejects overpayment', async () => {
      const s = (await owner().get(`/suppliers/${supplier.id}`)).body;
      await owner().post(`/suppliers/${supplier.id}/payments`, { amount: Number(s.balance) + 1 }).expect(400);
      await owner().post(`/suppliers/${supplier.id}/payments`, { amount: 10 }).expect(201);
      expect(Number((await owner().get(`/suppliers/${supplier.id}`)).body.balance)).toBeCloseTo(Number(s.balance) - 10);
    });
  });

  describe('FEFO sales', () => {
    let p: { id: string };
    beforeAll(async () => {
      p = await makeProduct(app, t.tokens.OWNER, { sellingPrice: 10 });
      await receive(app, t.tokens.OWNER, supplier.id, [
        { productId: p.id, batchNumber: 'LATE', expiryDate: day(400), quantity: 10, unitCost: 6 },
        { productId: p.id, batchNumber: 'SOON', expiryDate: day(30), quantity: 3, unitCost: 5, sellingPrice: 9 },
      ]);
      // An expired batch with stock must never be sold.
      const late = await prisma.inventoryBatch.findFirstOrThrow({ where: { productId: p.id, batchNumber: 'LATE' } });
      await prisma.inventoryBatch.create({ data: { pharmacyId: t.pharmacyId, productId: p.id, batchNumber: 'DEAD', expiryDate: new Date(`${day(-2)}T00:00:00Z`), quantity: 50, initialQuantity: 50, unitCost: 1, receivedAt: late.receivedAt } });
    });

    it('consumes the earliest-expiring sellable batch first and splits across batches', async () => {
      const sale = (await api(app, t.tokens.CASHIER).post('/sales', { items: [{ productId: p.id, quantity: 5 }], paymentMethod: 'CASH', amountPaid: 100 }).expect(201)).body;
      const lines = sale.items.map((i: { batchNumber: string; quantity: number; unitPrice: string }) => [i.batchNumber, i.quantity, i.unitPrice]).sort();
      expect(lines).toEqual([['LATE', 2, '10'], ['SOON', 3, '9']]);
      expect(sale.subtotal).toBe('47'); // 3×9 + 2×10
      expect(sale.totalCost).toBe('27'); // 3×5 + 2×6
      expect(sale.changeDue).toBe('53');
      expect(await batchQty(p.id, 'SOON')).toBe(0);
      expect(await batchQty(p.id, 'LATE')).toBe(8);
      expect(await batchQty(p.id, 'DEAD')).toBe(50);
      expect(await prisma.stockMovement.count({ where: { referenceId: sale.id, type: 'SALE' } })).toBe(2);
    });

    it('prevents overselling and leaves stock untouched on failure', async () => {
      const r = await api(app, t.tokens.CASHIER).post('/sales', { items: [{ productId: p.id, quantity: 9 }], paymentMethod: 'CARD' }).expect(409);
      expect(r.body.available).toBe(8); // the 50 expired units are not counted
      expect(await batchQty(p.id, 'LATE')).toBe(8);
    });

    it('prevents overselling under concurrent sales', async () => {
      const results = await Promise.all(Array.from({ length: 6 }, () => api(app, t.tokens.CASHIER).post('/sales', { items: [{ productId: p.id, quantity: 2 }], paymentMethod: 'CASH' })));
      const ok = results.filter((r) => r.status === 201).length;
      expect(ok).toBe(4);
      expect(results.every((r) => r.status === 201 || r.status === 409)).toBe(true);
      expect(await batchQty(p.id, 'LATE')).toBe(0);
    });

    it('refuses sales of inactive products and insufficient cash', async () => {
      const q = await makeProduct(app, t.tokens.OWNER);
      await receive(app, t.tokens.OWNER, supplier.id, [{ productId: q.id, batchNumber: 'Q', expiryDate: day(90), quantity: 5, unitCost: 1 }]);
      await api(app, t.tokens.CASHIER).post('/sales', { items: [{ productId: q.id, quantity: 1 }], paymentMethod: 'CASH', amountPaid: 1 }).expect(400);
      await owner().patch(`/products/${q.id}`, { isActive: false }).expect(200);
      await api(app, t.tokens.CASHIER).post('/sales', { items: [{ productId: q.id, quantity: 1 }], paymentMethod: 'CASH' }).expect(400);
    });

    it('caps discounts at the pharmacy maximum', async () => {
      const q = await makeProduct(app, t.tokens.OWNER, { sellingPrice: 100 });
      await receive(app, t.tokens.OWNER, supplier.id, [{ productId: q.id, batchNumber: 'D', expiryDate: day(90), quantity: 5, unitCost: 50 }]);
      await api(app, t.tokens.PHARMACIST).post('/sales', { items: [{ productId: q.id, quantity: 1 }], paymentMethod: 'CASH', discount: 10.01 }).expect(400);
      const s = (await api(app, t.tokens.PHARMACIST).post('/sales', { items: [{ productId: q.id, quantity: 1 }], paymentMethod: 'CASH', discount: 10 }).expect(201)).body;
      expect(s.total).toBe('90');
    });
  });

  describe('returns', () => {
    let p: { id: string }, sale: { id: string; items: { id: string; batchId: string; quantity: number }[] };
    beforeAll(async () => {
      p = await makeProduct(app, t.tokens.OWNER, { sellingPrice: 20 });
      await receive(app, t.tokens.OWNER, supplier.id, [{ productId: p.id, batchNumber: 'R1', expiryDate: day(120), quantity: 10, unitCost: 12 }]);
      // Subtotal 100, discount 10 → each unit refunds 18.
      sale = (await owner().post('/sales', { items: [{ productId: p.id, quantity: 5 }], paymentMethod: 'CASH', discount: 10 }).expect(201)).body;
    });

    it('restocks into the original batch with a proportional refund, keeping the invoice unchanged', async () => {
      const ret = (await owner().post('/returns', { saleId: sale.id, reason: 'Customer changed mind', items: [{ saleItemId: sale.items[0].id, quantity: 2, restock: true }] }).expect(201)).body;
      expect(ret.refundAmount).toBe('36');
      expect(ret.items[0].disposition).toBe('RESTOCKED');
      expect(await batchQty(p.id, 'R1')).toBe(7);
      const s = (await owner().get(`/sales/${sale.id}`)).body;
      expect(s.total).toBe('90');
      expect(s.netTotal).toBe('54.00');
      expect(await prisma.stockMovement.count({ where: { referenceId: ret.id, type: 'RETURN', quantity: 2 } })).toBe(1);
    });

    it('rejects returning more than was sold, including across returns', async () => {
      await owner().post('/returns', { saleId: sale.id, reason: 'too many', items: [{ saleItemId: sale.items[0].id, quantity: 4, restock: true }] }).expect(409);
      await owner().post('/returns', { saleId: sale.id, reason: 'okay', items: [{ saleItemId: sale.items[0].id, quantity: 3, restock: false }] }).expect(201);
      await owner().post('/returns', { saleId: sale.id, reason: 'none left', items: [{ saleItemId: sale.items[0].id, quantity: 1, restock: true }] }).expect(409);
      expect(await batchQty(p.id, 'R1')).toBe(7); // restock:false is quarantined, not added
    });

    it('quarantines returns of expired batches instead of restocking', async () => {
      const q = await makeProduct(app, t.tokens.OWNER);
      await receive(app, t.tokens.OWNER, supplier.id, [{ productId: q.id, batchNumber: 'X', expiryDate: day(5), quantity: 5, unitCost: 1 }]);
      const s = (await owner().post('/sales', { items: [{ productId: q.id, quantity: 2 }], paymentMethod: 'CASH' }).expect(201)).body;
      await prisma.inventoryBatch.updateMany({ where: { productId: q.id }, data: { expiryDate: new Date(`${day(-1)}T00:00:00Z`) } });
      const r = (await owner().post('/returns', { saleId: s.id, reason: 'returned after expiry', items: [{ saleItemId: s.items[0].id, quantity: 1, restock: true }] }).expect(201)).body;
      expect(r.items[0].disposition).toBe('QUARANTINED');
      expect(await batchQty(q.id, 'X')).toBe(3);
    });

    it('cashiers cannot create returns', async () => {
      await api(app, t.tokens.CASHIER).post('/returns', { saleId: sale.id, reason: 'x x x', items: [{ saleItemId: sale.items[0].id, quantity: 1, restock: true }] }).expect(403);
    });
  });

  describe('inventory adjustments and write-offs', () => {
    it('audits every change and never goes negative', async () => {
      const p = await makeProduct(app, t.tokens.OWNER);
      await receive(app, t.tokens.OWNER, supplier.id, [{ productId: p.id, batchNumber: 'ADJ', expiryDate: day(60), quantity: 4, unitCost: 2 }]);
      const b = await prisma.inventoryBatch.findFirstOrThrow({ where: { productId: p.id } });
      await owner().post('/inventory/adjustments', { batchId: b.id, quantityChange: -5, reason: 'broken' }).expect(409);
      await owner().post('/inventory/adjustments', { batchId: b.id, quantityChange: -1, reason: 'broken bottle' }).expect(201);
      await api(app, t.tokens.PHARMACIST).post(`/inventory/batches/${b.id}/write-off`, { reason: 'expired' }).expect(403);
      await owner().post(`/inventory/batches/${b.id}/write-off`, { reason: 'damaged stock' }).expect(201);
      expect(await batchQty(p.id, 'ADJ')).toBe(0);
      const moves = await prisma.stockMovement.findMany({ where: { batchId: b.id }, orderBy: { createdAt: 'asc' } });
      expect(moves.map((m) => [m.type, m.quantity, m.balanceAfter])).toEqual([['PURCHASE', 4, 4], ['ADJUSTMENT', -1, 3], ['WRITE_OFF', -3, 0]]);
      expect(await prisma.auditLog.count({ where: { entityId: b.id } })).toBe(2);
    });
  });

  describe('financial calculations', () => {
    it('separates revenue, COGS, gross profit and expenses using real transactions', async () => {
      const tt = await makeTenant(app, prisma);
      const o = api(app, tt.tokens.OWNER);
      const sup = await makeSupplier(app, tt.tokens.OWNER);
      const p = await makeProduct(app, tt.tokens.OWNER, { sellingPrice: 50 });
      await receive(app, tt.tokens.OWNER, sup.id, [{ productId: p.id, batchNumber: 'F', expiryDate: day(200), quantity: 10, unitCost: 30 }]);
      const s = (await o.post('/sales', { items: [{ productId: p.id, quantity: 4 }], paymentMethod: 'CASH', discount: 20 }).expect(201)).body;
      await o.post('/returns', { saleId: s.id, reason: 'return one', items: [{ saleItemId: s.items[0].id, quantity: 1, restock: true }] }).expect(201);
      await o.post('/expenses', { category: 'rent', amount: 15, date: day(0) }).expect(201);
      const sum = (await o.get(`/reports/summary?from=${day(0)}&to=${day(0)}`).expect(200)).body;
      // gross 200, discount 20, refund 1×50×(180/200)=45 → net revenue 135
      expect(sum).toMatchObject({ grossSales: '200.00', discounts: '20.00', refunds: '45.00', netRevenue: '135.00', cogs: '90.00', grossProfit: '45.00', expenses: '15.00', netProfitEstimate: '30.00', salesCount: 1 });
      const dash = (await o.get('/dashboard').expect(200)).body;
      expect(dash.todaySales).toBe('135.00');
      expect(dash.todayGrossProfit).toBe('45.00');
      expect(dash.totalProducts).toBe(1);
    });
  });
});
