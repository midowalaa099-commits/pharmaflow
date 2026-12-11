import { Body, Controller, ForbiddenException, Get, HttpCode, Injectable, Logger, Module, Post, Query, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { createHmac, timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { Public } from '../common/auth-user';
import { dateOnly, todayInTz } from '../common/dates';
import { config } from '../config';
import { PrismaService } from '../prisma/prisma.service';

/**
 * WhatsApp Cloud API integration — PREPARED, NOT ACTIVE.
 * Flow: webhook → identify pharmacy by phone_number_id → search products in the DB →
 * reply with verified price/availability. Nothing is sent unless credentials are configured.
 */
export interface InboundMessage { pharmacyPhoneNumberId: string; from: string; text: string }

export interface WhatsAppSender { send(phoneNumberId: string, to: string, text: string): Promise<{ sent: boolean; reason?: string }> }

@Injectable()
export class CloudApiSender implements WhatsAppSender {
  private log = new Logger('WhatsApp');
  async send(phoneNumberId: string, to: string, text: string) {
    const token = config().WHATSAPP_ACCESS_TOKEN;
    if (!token) {
      this.log.warn('WHATSAPP_ACCESS_TOKEN not set: reply not sent');
      return { sent: false, reason: 'not_configured' };
    }
    const res = await fetch(`https://graph.facebook.com/${config().WHATSAPP_GRAPH_API_VERSION}/${encodeURIComponent(phoneNumberId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, type: 'text', text: { body: text } }),
    });
    if (!res.ok) this.log.error(`WhatsApp send failed: ${res.status}`);
    return { sent: res.ok, reason: res.ok ? undefined : `http_${res.status}` };
  }
}

const MEDICAL = /(جرعة|دواء بديل|بديل|علاج|أعراض|وصفة|حامل|ألم|dose|dosage|symptom|treat|prescri|pregnan|side effect|substitute)/i;
export const MEDICAL_REFUSAL = 'لا يمكننا تقديم استشارات طبية عبر الرسائل. يُرجى استشارة الصيدلي أو الطبيب مباشرة.';

@Injectable()
export class WhatsAppService {
  constructor(private prisma: PrismaService, private sender: CloudApiSender) {}

  /** Parses the Cloud API webhook payload into simple text messages. */
  parse(body: any): InboundMessage[] {
    const out: InboundMessage[] = [];
    for (const entry of body?.entry ?? []) for (const change of entry?.changes ?? []) {
      const v = change?.value;
      for (const m of v?.messages ?? []) {
        if (m?.type === 'text' && typeof m.text?.body === 'string') out.push({ pharmacyPhoneNumberId: String(v?.metadata?.phone_number_id ?? ''), from: String(m.from), text: m.text.body.slice(0, 500) });
      }
    }
    return out;
  }

  /** Builds a reply from verified database data only. Returns null if the pharmacy is unknown. */
  async reply(msg: InboundMessage): Promise<string | null> {
    const ph = await this.prisma.pharmacy.findUnique({ where: { whatsappPhoneNumberId: msg.pharmacyPhoneNumberId } });
    if (!ph) return null;
    if (MEDICAL.test(msg.text)) return MEDICAL_REFUSAL;
    const q = msg.text.trim();
    const today = dateOnly(todayInTz(ph.timezone));
    const products = await this.prisma.product.findMany({
      where: { pharmacyId: ph.id, isActive: true, archivedAt: null, OR: [{ nameAr: { contains: q, mode: 'insensitive' } }, { nameEn: { contains: q, mode: 'insensitive' } }] },
      include: { batches: { where: { isActive: true, quantity: { gt: 0 }, expiryDate: { gt: today } }, select: { quantity: true } } },
      take: 5,
    });
    if (!products.length) return `لم نجد منتجًا مطابقًا لـ "${q}". يمكنك الاتصال بالصيدلية${ph.phone ? ` على ${ph.phone}` : ''}.`;
    return products.map((p) => {
      const stock = p.batches.reduce((s, b) => s + b.quantity, 0);
      return `• ${p.nameAr}: ${stock > 0 ? `متوفر — ${p.sellingPrice.toFixed(2)} ${ph.currency}` : 'غير متوفر حاليًا'}`;
    }).join('\n');
  }

  async handle(body: unknown) {
    const results = [];
    for (const m of this.parse(body)) {
      const text = await this.reply(m);
      if (text) results.push(await this.sender.send(m.pharmacyPhoneNumberId, m.from, text));
    }
    return results;
  }

  verifySignature(raw: Buffer | undefined, header: string | undefined) {
    const secret = config().WHATSAPP_APP_SECRET;
    if (!secret || !raw || !header?.startsWith('sha256=')) return false;
    const expected = Buffer.from(createHmac('sha256', secret).update(raw).digest('hex'));
    const got = Buffer.from(header.slice(7));
    return expected.length === got.length && timingSafeEqual(expected, got);
  }
}

@ApiExcludeController()
@Public()
@SkipThrottle()
@Controller('whatsapp/webhook')
class WhatsAppController {
  constructor(private wa: WhatsAppService) {}

  /** Meta's subscription handshake. */
  @Get()
  verify(@Query('hub.mode') mode: string, @Query('hub.verify_token') token: string, @Query('hub.challenge') challenge: string) {
    const expected = config().WHATSAPP_VERIFY_TOKEN;
    if (!expected || mode !== 'subscribe' || token !== expected) throw new ForbiddenException();
    return challenge;
  }

  @Post()
  @HttpCode(200)
  async receive(@Req() req: Request & { rawBody?: Buffer }, @Body() body: unknown) {
    if (!this.wa.verifySignature(req.rawBody, req.headers['x-hub-signature-256'] as string)) throw new ForbiddenException('Invalid signature');
    await this.wa.handle(body);
    return { ok: true };
  }
}

@Module({ controllers: [WhatsAppController], providers: [WhatsAppService, CloudApiSender], exports: [WhatsAppService] })
export class WhatsAppModule {}
