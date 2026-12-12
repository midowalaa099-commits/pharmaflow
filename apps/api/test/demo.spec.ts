// Demo mode: account-locking actions are blocked, and the reset endpoint only answers the cron secret.
const CRON_SECRET = 'c'.repeat(40);
process.env.DEMO_MODE = 'true';
process.env.CRON_SECRET = CRON_SECRET;
// The real reset truncates every table, which would break the other suites sharing this database.
jest.mock('../src/demo/demo-seed', () => ({ resetDemo: jest.fn().mockResolvedValue(undefined) }));

import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { resetDemo } from '../src/demo/demo-seed';
import { PrismaService } from '../src/prisma/prisma.service';
import { api, bootApp, makeTenant, PASSWORD, Tenant } from './helpers';

describe('Demo mode', () => {
  let app: INestApplication, prisma: PrismaService, t: Tenant;
  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    t = await makeTenant(app, prisma);
  });
  afterAll(() => app.close());

  it('blocks password changes and employee/role management', async () => {
    await api(app, t.tokens.OWNER).post('/auth/change-password').send({ currentPassword: PASSWORD, newPassword: 'NewPassw0rd!' }).expect(403);
    await api(app, t.tokens.OWNER).patch(`/users/${t.userIds.CASHIER}`).send({ isActive: false }).expect(403);
    await api(app, t.tokens.OWNER).post('/users').send({ name: 'x', email: 'x@test.local', password: 'Passw0rd!x', roleId: t.roleIds.CASHIER }).expect(403);
    await api(app, t.tokens.OWNER).put(`/roles/${t.roleIds.CASHIER}/permissions`).send({ permissions: [] }).expect(403);
  });

  it('still allows normal work and reading employees', async () => {
    await api(app, t.tokens.OWNER).get('/users').expect(200);
    await api(app, t.tokens.OWNER).post('/categories').send({ nameAr: 'تجربة' }).expect(201);
  });

  it('answers the reset only with the cron secret', async () => {
    const http = () => request(app.getHttpServer());
    await http().get('/api/demo/reset').expect(404);
    await http().get('/api/demo/reset').set('Authorization', 'Bearer wrong').expect(404);
    expect(resetDemo).not.toHaveBeenCalled();
    await http().get('/api/demo/reset').set('Authorization', `Bearer ${CRON_SECRET}`).expect(200);
    expect(resetDemo).toHaveBeenCalledTimes(1);
  });
});
