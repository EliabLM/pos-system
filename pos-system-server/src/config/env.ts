import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3001),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  // Better Auth, read by @pos/core, which refuses to start in production without
  // them. The secret is the web's; the URL is the public origin of this API.
  BETTER_AUTH_SECRET: z.string().optional(),
  BETTER_AUTH_URL: z.string().url().optional(),
  // Public origin of the web: without the images' bucket (S3_*, read by the
  // core), product image URLs point at it, as before #347. Required in
  // production, where there is no sensible default.
  WEB_URL: z.string().url().optional(),
  DATABASE_URL: z.string().url().optional(),
  DIRECT_URL: z.string().url().optional(),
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
