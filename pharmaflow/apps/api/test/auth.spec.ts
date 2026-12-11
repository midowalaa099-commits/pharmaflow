import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { api, bootApp, makeTenant, PASSWORD, Tenant } from './helpers';

const cookieOf = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('pf_rt='))!.split(';')[0];

describe('Authentication', () => {
  let app: INestApplication, prisma: PrismaService, t: Tenant, email: string;
  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    t = await makeTenant(app, prisma);
    email = (await prisma.user.findUniqueOrThrow({ where: { id: t.userIds.CASHIER } })).email;
  });
  afterAll(() => app.close());
  const http = () => request(app.getHttpServer());

  it('logs in, sets an httpOnly refresh cookie, and never returns the password hash', async () => {
    const res = await http().post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
    expect(res.body.accessToken).toBeTruthy();
    expect(res.body.user.permissions).toContain('sales.create');
    expect(JSON.stringify(res.body)).not.toContain('passwordHash');
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('pf_rt='))!;
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
  });

  it('rejects wrong passwords and unknown emails with the same message', async () => {
    const a = await http().post('/api/auth/login').send({ email, password: 'wrong-password' }).expect(401);
    const b = await http().post('/api/auth/login').send({ email: 'nobody@test.local', password: 'wrong-password' }).expect(401);
    expect(a.body.message).toEqual(b.body.message);
  });

  it('rejects requests without a valid token', async () => {
    await http().get('/api/products').expect(401);
    await http().get('/api/products').set('Authorization', 'Bearer not-a-jwt').expect(401);
  });

  it('returns the profile for /auth/me', async () => {
    const res = await api(app, t.tokens.OWNER).get('/auth/me').expect(200);
    expect(res.body.roleKey).toBe('OWNER');
    expect(res.body.pharmacy.id).toBe(t.pharmacyId);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const login = await http().post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
    const first = cookieOf(login);
    const r1 = await http().post('/api/auth/refresh').set('Cookie', first).expect(200);
    const second = cookieOf(r1);
    expect(second).not.toEqual(first);
    // Replaying the first (now revoked) token is treated as theft...
    await http().post('/api/auth/refresh').set('Cookie', first).expect(401);
    // ...and invalidates the token issued from it as well.
    await http().post('/api/auth/refresh').set('Cookie', second).expect(401);
  });

  it('logout revokes the refresh token', async () => {
    const login = await http().post('/api/auth/login').send({ email, password: PASSWORD }).expect(200);
    const c = cookieOf(login);
    await http().post('/api/auth/logout').set('Cookie', c).expect(204);
    await http().post('/api/auth/refresh').set('Cookie', c).expect(401);
  });

  it('blocks deactivated users immediately, even with a valid access token', async () => {
    await api(app, t.tokens.OWNER).patch(`/users/${t.userIds.PHARMACIST}`, { isActive: false }).expect(200);
    await api(app, t.tokens.PHARMACIST).get('/products').expect(401);
  });
});
