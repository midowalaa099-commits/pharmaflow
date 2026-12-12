import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { timingSafeEqual } from 'crypto';
import { isIP } from 'net';
import { config } from '../config';

type Req = { ip?: string; headers: Record<string, string | string[] | undefined> };
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * The web app proxies /api to this service, so req.ip is the proxy's address for every user.
 * The proxy forwards the real client IP with a shared secret; trust it only when the secret matches.
 */
export function clientIp(req: Req): string {
  const secret = config().PROXY_SHARED_SECRET;
  const given = one(req.headers['x-pf-proxy-secret']);
  const ip = one(req.headers['x-pf-client-ip'])?.trim();
  if (secret && given && ip && isIP(ip) && same(given, secret)) return ip;
  return req.ip ?? 'unknown';
}

@Injectable()
export class ClientIpThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Req): Promise<string> {
    return clientIp(req);
  }
}
