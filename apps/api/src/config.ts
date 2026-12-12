import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  AI_PROVIDER: z.string().default('anthropic'),
  ANTHROPIC_API_KEY: z.string().optional(),
  AI_MODEL: z.string().default('claude-opus-5-5'),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_ACCESS_TOKEN: z.string().optional(),
  WHATSAPP_GRAPH_API_VERSION: z.string().default('v21.0'),
  // Shared with the web proxy so the API can trust the client IP it forwards (rate limiting).
  PROXY_SHARED_SECRET: z.string().min(32).optional(),
  // Public demo: locks account settings; GET /api/demo/reset (Bearer CRON_SECRET) reseeds the demo data.
  DEMO_MODE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  CRON_SECRET: z.string().min(32).optional(),
}).refine((c) => c.NODE_ENV !== 'production' || !/change-me|dev-only/i.test(c.JWT_ACCESS_SECRET), {
  path: ['JWT_ACCESS_SECRET'], message: 'placeholder secret is not allowed in production',
});

export type AppConfig = z.infer<typeof schema>;

let cached: AppConfig | undefined;

/** Validated environment. Fails fast at boot when a required secret is missing. */
export function config(): AppConfig {
  if (!cached) {
    const parsed = schema.safeParse(process.env);
    if (!parsed.success) {
      throw new Error('Invalid environment: ' + parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
    }
    cached = parsed.data;
  }
  return cached;
}
