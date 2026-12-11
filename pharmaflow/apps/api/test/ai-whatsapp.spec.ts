import { INestApplication } from '@nestjs/common';
import { createHmac } from 'crypto';
import request from 'supertest';
import { AiService } from '../src/ai/ai.module';
import { config } from '../src/config';
import { LlmProvider } from '../src/ai/providers/llm-provider';
import { PrismaService } from '../src/prisma/prisma.service';
import { MEDICAL_REFUSAL, WhatsAppService } from '../src/whatsapp/whatsapp.module';
import { api, bootApp, day, makeProduct, makeSupplier, makeTenant, receive, Tenant } from './helpers';

describe('AI assistant tools', () => {
  let app: INestApplication, prisma: PrismaService, t: Tenant;
  beforeAll(async () => {
    ({ app, prisma } = await bootApp());
    t = await makeTenant(app, prisma);
  });
  afterAll(() => app.close());

  it('degrades gracefully when no provider key is configured', async () => {
    expect((await api(app, t.tokens.OWNER).get('/ai/status').expect(200)).body.configured).toBe(false);
    const r = await api(app, t.tokens.OWNER).post('/ai/chat', { message: 'لخص مبيعات الشهر' }).expect(200);
    expect(r.body.configured).toBe(false);
    expect(r.body.answer).toContain('غير مُفعّل');
  });

  it('only exposes and runs tools the user is permitted to use', async () => {
    const pharmacistTools = (await api(app, t.tokens.PHARMACIST).get('/ai/tools').expect(200)).body.map((x: { name: string }) => x.name);
    expect(pharmacistTools).toContain('get_low_stock_products');
    expect(pharmacistTools).not.toContain('get_sales_summary');
    await api(app, t.tokens.PHARMACIST).post('/ai/tools/get_sales_summary', {}).expect(403);
    await api(app, t.tokens.CASHIER).get('/ai/tools').expect(403);
    await api(app, t.tokens.OWNER).post('/ai/tools/get_sales_summary', {}).expect(200);
  });

  it('validates tool inputs', async () => {
    await api(app, t.tokens.OWNER).post('/ai/tools/get_expiring_batches', { input: { days: 'ninety' } }).expect(400);
    await api(app, t.tokens.OWNER).post('/ai/tools/get_expiring_batches', { input: { days: 30, extra: 1 } }).expect(400);
    await api(app, t.tokens.OWNER).post('/ai/tools/drop_tables', {}).expect(404);
  });

  it('feeds only permitted, pharmacy-scoped tool data to the model and records it', async () => {
    const p = await makeProduct(app, t.tokens.OWNER, { nameAr: 'فيتامين اختبار' });
    await receive(app, t.tokens.OWNER, (await makeSupplier(app, t.tokens.OWNER)).id, [{ productId: p.id, batchNumber: 'AI', expiryDate: day(20), quantity: 3, unitCost: 1 }]);
    const calls: string[] = [];
    const fake: LlmProvider = {
      name: 'fake', isConfigured: () => true,
      userMessage: (text) => ({ role: 'user', content: text }),
      toolResults: (r) => ({ role: 'user', content: r }),
      turn: async (_s, history, tools) => {
        calls.push(tools.map((x) => x.name).join(','));
        const last = history[history.length - 1] as { content: unknown };
        if (Array.isArray(last.content)) return { text: 'البيانات الفعلية: دفعة واحدة تنتهي قريبًا.', toolCalls: [], done: true, assistantMessage: {} };
        return { text: '', done: false, assistantMessage: {}, toolCalls: [{ id: '1', name: 'get_expiring_batches', input: { days: 30 } }, { id: '2', name: 'get_sales_summary', input: {} }] };
      },
    };
    const svc = app.get(AiService) as unknown as { llm: LlmProvider };
    const real = svc.llm;
    svc.llm = fake;
    try {
      const r = await api(app, t.tokens.PHARMACIST).post('/ai/chat', { message: 'ما الأدوية القريبة من الانتهاء؟' }).expect(200);
      expect(calls[0]).not.toContain('get_sales_summary');
      const expiring = r.body.toolRuns.find((x: { tool: string }) => x.tool === 'get_expiring_batches');
      expect(expiring.data[0].nameAr).toBe('فيتامين اختبار');
      // A tool the model requests but the user may not use is refused, not executed.
      expect(r.body.toolRuns.find((x: { tool: string }) => x.tool === 'get_sales_summary').error).toMatch(/Not allowed/);
      const conv = await api(app, t.tokens.PHARMACIST).get(`/ai/conversations/${r.body.conversationId}`).expect(200);
      expect(conv.body.messages).toHaveLength(2);
      await api(app, t.tokens.OWNER).get(`/ai/conversations/${r.body.conversationId}`).expect(404);
    } finally {
      svc.llm = real;
    }
  });
});

describe('WhatsApp integration (prepared)', () => {
  let app: INestApplication, prisma: PrismaService;
  beforeAll(async () => ({ app, prisma } = await bootApp()));
  afterAll(() => app.close());

  it('refuses webhook verification and messages when not configured', async () => {
    await request(app.getHttpServer()).get('/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=123').expect(403);
    await request(app.getHttpServer()).post('/api/whatsapp/webhook').send({}).expect(403);
  });

  it('verifies the handshake and HMAC signature when configured', async () => {
    Object.assign(config(), { WHATSAPP_VERIFY_TOKEN: 'vt', WHATSAPP_APP_SECRET: 'secret' });
    const res = await request(app.getHttpServer()).get('/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=123').expect(200);
    expect(res.text).toBe('123');
    const body = JSON.stringify({ entry: [] });
    const sig = 'sha256=' + createHmac('sha256', 'secret').update(body).digest('hex');
    await request(app.getHttpServer()).post('/api/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', sig).send(body).expect(200);
    await request(app.getHttpServer()).post('/api/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', 'sha256=bad').send(body).expect(403);
  });

  it('answers from verified DB data and never gives medical advice', async () => {
    const t = await makeTenant(app, prisma);
    await prisma.pharmacy.update({ where: { id: t.pharmacyId }, data: { whatsappPhoneNumberId: `pn-${t.pharmacyId}` } });
    const p = await makeProduct(app, t.tokens.OWNER, { nameAr: 'شراب الكحة التجريبي', sellingPrice: 33 });
    await receive(app, t.tokens.OWNER, (await makeSupplier(app, t.tokens.OWNER)).id, [{ productId: p.id, batchNumber: 'W', expiryDate: day(50), quantity: 2, unitCost: 1 }]);
    const wa = app.get(WhatsAppService);
    expect(await wa.reply({ pharmacyPhoneNumberId: `pn-${t.pharmacyId}`, from: '1', text: 'شراب الكحة' })).toContain('33.00');
    expect(await wa.reply({ pharmacyPhoneNumberId: `pn-${t.pharmacyId}`, from: '1', text: 'ما الجرعة المناسبة لطفلي؟' })).toBe(MEDICAL_REFUSAL);
    expect(await wa.reply({ pharmacyPhoneNumberId: 'unknown', from: '1', text: 'x' })).toBeNull();
  });
});
