import { INestApplication } from '@nestjs/common';
import { PrismaService } from '../src/prisma/prisma.service';
import { api, bootApp, day, makeProduct, makeSupplier, makeTenant, receive, Tenant } from './helpers';

describe('Authorization and pharmacy data isolation', () => {
  let app: INestApplication, prisma: PrismaService, a: Tenant, b: Tenant;
  let productA: { id: string }, supplierA: { id: string };
  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    a = await makeTenant(app, prisma);
    b = await makeTenant(app, prisma);
    productA = await makeProduct(app, a.tokens.OWNER);
    supplierA = await makeSupplier(app, a.tokens.OWNER);
    await receive(app, a.tokens.OWNER, supplierA.id, [{ productId: productA.id, batchNumber: 'A1', expiryDate: day(200), quantity: 10, unitCost: 10 }]);
  });
  afterAll(() => app.close());

  it('enforces role permissions on the server', async () => {
    await api(app, a.tokens.CASHIER).post('/products', { nameAr: 'x', sku: 'x', purchasePrice: 1, sellingPrice: 2 }).expect(403);
    await api(app, a.tokens.CASHIER).get('/reports/summary').expect(403);
    await api(app, a.tokens.CASHIER).get('/users').expect(403);
    await api(app, a.tokens.PHARMACIST).post(`/purchases/x/confirm`).expect(403);
    await api(app, a.tokens.MANAGER).patch('/pharmacy', { name: 'x' }).expect(403);
    await api(app, a.tokens.OWNER).patch('/pharmacy', { name: 'Renamed' }).expect(200);
  });

  it('hides financial figures from roles without reports.financial', async () => {
    const res = await api(app, a.tokens.CASHIER).get('/dashboard').expect(200);
    expect(res.body.todayGrossProfit).toBeNull();
  });

  it('does not let a cashier apply discounts', async () => {
    await api(app, a.tokens.CASHIER).post('/sales', { items: [{ productId: productA.id, quantity: 1 }], paymentMethod: 'CASH', discount: 1 }).expect(403);
  });

  it('returns 404 for another pharmacy’s records (no IDOR)', async () => {
    await api(app, b.tokens.OWNER).get(`/products/${productA.id}`).expect(404);
    await api(app, b.tokens.OWNER).patch(`/products/${productA.id}`, { sellingPrice: 1 }).expect(404);
    await api(app, b.tokens.OWNER).get(`/suppliers/${supplierA.id}`).expect(404);
    const list = await api(app, b.tokens.OWNER).get('/products').expect(200);
    expect(list.body.items.find((p: { id: string }) => p.id === productA.id)).toBeUndefined();
    const batches = await api(app, b.tokens.OWNER).get('/inventory/batches').expect(200);
    expect(batches.body.total).toBe(0);
  });

  it('rejects cross-pharmacy references inside documents', async () => {
    const supplierB = await makeSupplier(app, b.tokens.OWNER);
    await api(app, b.tokens.OWNER).post('/purchases', { supplierId: supplierB.id, items: [{ productId: productA.id, batchNumber: 'X', expiryDate: day(100), quantity: 1, unitCost: 1 }] }).expect(400);
    await api(app, b.tokens.OWNER).post('/purchases', { supplierId: supplierA.id, items: [{ productId: productA.id, batchNumber: 'X', expiryDate: day(100), quantity: 1, unitCost: 1 }] }).expect(400);
    await api(app, b.tokens.OWNER).post('/sales', { items: [{ productId: productA.id, quantity: 1 }], paymentMethod: 'CASH' }).expect(400);
    const batch = await prisma.inventoryBatch.findFirstOrThrow({ where: { productId: productA.id } });
    await api(app, b.tokens.OWNER).post('/inventory/adjustments', { batchId: batch.id, quantityChange: -1, reason: 'steal' }).expect(404);
    await api(app, b.tokens.OWNER).patch(`/users/${a.userIds.CASHIER}`, { isActive: false }).expect(404);
  });

  it('limits sales visibility for users without sales.viewAll', async () => {
    const own = (await api(app, a.tokens.CASHIER).post('/sales', { items: [{ productId: productA.id, quantity: 1 }], paymentMethod: 'CASH' }).expect(201)).body;
    const other = (await api(app, a.tokens.OWNER).post('/sales', { items: [{ productId: productA.id, quantity: 1 }], paymentMethod: 'CASH' }).expect(201)).body;
    await api(app, a.tokens.CASHIER).get(`/sales/${own.id}`).expect(200);
    await api(app, a.tokens.CASHIER).get(`/sales/${other.id}`).expect(404);
    const list = await api(app, a.tokens.CASHIER).get('/sales').expect(200);
    expect(list.body.items.every((s: { cashier: { id: string } }) => s.cashier.id === a.userIds.CASHIER)).toBe(true);
  });

  it('prevents privilege escalation in role management', async () => {
    // Manager cannot grant a permission they do not hold.
    await api(app, a.tokens.MANAGER).put(`/roles/${a.roleIds.CASHIER}/permissions`, { permissions: ['settings.manage'] }).expect(403);
    // Manager cannot create owners or touch the owner account.
    await api(app, a.tokens.MANAGER).post('/users', { name: 'Evil', email: `evil-${Date.now()}@t.local`, password: 'Passw0rd!x', roleId: a.roleIds.OWNER }).expect(403);
    await api(app, a.tokens.MANAGER).patch(`/users/${a.userIds.OWNER}`, { isActive: false }).expect(403);
    // Owner role is immutable.
    await api(app, a.tokens.OWNER).put(`/roles/${a.roleIds.OWNER}/permissions`, { permissions: [] }).expect(400);
    // Permission changes take effect on the next request.
    await api(app, a.tokens.OWNER).put(`/roles/${a.roleIds.CASHIER}/permissions`, { permissions: ['dashboard.view'] }).expect(200);
    await api(app, a.tokens.CASHIER).get('/products').expect(403);
  });

  it('rejects unknown fields (mass assignment)', async () => {
    await api(app, a.tokens.OWNER).patch(`/products/${productA.id}`, { pharmacyId: b.pharmacyId }).expect(400);
  });
});
