import { NextResponse, type NextRequest } from 'next/server';

// Proxies /api/* to the API and forwards the visitor's IP, so the API's rate limits are per user
// (it would otherwise see this proxy's address for everyone). Client-supplied copies of the
// forwarding headers are always stripped; the shared secret never reaches the browser.
export function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.delete('x-pf-proxy-secret');
  headers.delete('x-pf-client-ip');
  const secret = process.env.PROXY_SHARED_SECRET;
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip');
  if (secret && ip) {
    headers.set('x-pf-proxy-secret', secret);
    headers.set('x-pf-client-ip', ip);
  }
  const target = new URL(req.nextUrl.pathname + req.nextUrl.search, process.env.API_URL ?? 'http://localhost:4000');
  return NextResponse.rewrite(target, { request: { headers } });
}

export const config = { matcher: '/api/:path*' };
