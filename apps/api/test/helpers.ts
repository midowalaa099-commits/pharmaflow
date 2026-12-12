import { INestApplication } from '@nestjs/common';
import { RoleKey } from '@pharmaflow/shared';
import * as bcrypt from 'bcryptjs';
import request from 'supertest';
import { createPharmacy } from '../src/common/pharmacy';
import { createApp } from '../src/bootstrap';
import { addDays, todayInTz } from '../src/common/dates';
import { PrismaService } from '../src/prisma/prisma.service';

export const PASSWORD = 'Passw0rd!';
let seq = 0;

export async function bootApp() {
  const app = await createApp();
  await app.init();
  return { app, prisma: app.get(PrismaService) };
}

export interface Tenant {
  pharmacyId: string;
  tokens: Record<RoleKey, string>;
  userIds: Record<RoleKey, string>;
  roleIds: Record<RoleKey, string>;
}

/** Creates an isolated pharmacy with one user per role, all logged in. */
export async function makeTenant(app: INestApplication, prisma: PrismaService): Promise<Tenant> {
  const n = ++seq + '-' + Date.now();
  const { pharmacy, roles } = await createPharmacy(prisma, `صيدلية ${n}`, `Pharmacy ${n}`);
  const hash = await bcrypt.hash(PASSWORD, 4);
  const tokens = {} as Record<RoleKey, string>, userIds = {} as Record<RoleKey, string>;
  for (const key of ['OWNER', 'MANAGER', 'PHARMACIST', 'CASHIER'] as RoleKey[]) {
    const email = `${key.toLowerCase()}-${n}@test.local`;
    userIds[key] = (await prisma.user.create({ data: { pharmacyId: pharmacy.id, roleId: roles[key], name: key, email, passwordHash: hash } })).id;
    const res = await request(app.getHttpServer()).post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
    tokens[key] = res.body.accessToken;
  }
  return { pharmacyId: pharmacy.id, tokens, userIds, roleIds: roles };
}

export const api = (app: INestApplication, token: string) => {
  const s = request(app.getHttpServer());
  const auth = (r: request.Test) => r.set('Authorization', `Bearer ${token}`);
  return {
    get: (u: string) => auth(s.get(`/api${u}`)),
    post: (u: string, body?: object) => auth(s.post(`/api${u}`)).send(body ?? {}),
    upload: (u: string) => auth(s.post(`/api${u}`)),
    put: (u: string, body?: object) => auth(s.put(`/api${u}`)).send(body ?? {}),
    patch: (u: string, body?: object) => auth(s.patch(`/api${u}`)).send(body ?? {}),
    del: (u: string) => auth(s.delete(`/api${u}`)),
  };
};

export const day = (offset: number) => addDays(todayInTz('Africa/Cairo'), offset);

let sku = 0;
export async function makeProduct(app: INestApplication, token: string, over: Record<string, unknown> = {}) {
  const res = await api(app, token).post('/products', { nameAr: `منتج ${++sku}`, nameEn: `Product ${sku}`, sku: `T-${Date.now()}-${sku}`, purchasePrice: 10, sellingPrice: 15, minStockLevel: 5, ...over }).expect(201);
  return res.body;
}

export async function makeSupplier(app: INestApplication, token: string) {
  return (await api(app, token).post('/suppliers', { name: `Supplier ${Date.now()}-${++sku}` }).expect(201)).body;
}

/** Creates and confirms a purchase; returns the confirmed purchase. */
export async function receive(app: INestApplication, token: string, supplierId: string, items: { productId: string; batchNumber: string; expiryDate: string; quantity: number; unitCost: number; sellingPrice?: number }[], extra: object = {}) {
  const draft = (await api(app, token).post('/purchases', { supplierId, items, ...extra }).expect(201)).body;
  return (await api(app, token).post(`/purchases/${draft.id}/confirm`).expect(201)).body;
}
