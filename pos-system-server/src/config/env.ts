import { z } from 'zod';
import { EMAIL_DAILY_LIMIT } from '@pos/core/email-quota';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  BETTER_AUTH_SECRET: z.string().optional(),
  BETTER_AUTH_URL: z.string().url().optional(),
  WEB_URL: z.string().url().optional(),
  DATABASE_URL: z.string().url().optional(),
  DIRECT_URL: z.string().url().optional(),
  RESEND_API_KEY: z.string().optional(),
  RESEND_API_URL: z.string().url().optional(),
  EMAIL_FROM: z.string().optional(),
  RESEND_WEBHOOK_SECRET: z.string().optional(),
  EMAIL_DAILY_LIMIT: z.preprocess((value) => (value === '' ? undefined : value), z.coerce.number().int().min(0).default(EMAIL_DAILY_LIMIT)),
}).transform((value, ctx) => {
  if (value.WEB_URL) return { ...value, WEB_URL: value.WEB_URL };
  if (value.NODE_ENV === 'production') {
    ctx.addIssue({ code: 'custom', path: ['WEB_URL'], message: 'es obligatoria en producción' });
    return z.NEVER;
  }
  return { ...value, WEB_URL: 'http://localhost:3000' };
});

export type Env = z.output<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  ${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

export const env = loadEnv();
