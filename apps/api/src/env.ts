import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  // Railway injects PORT for web-facing services; API_PORT covers local/dev.
  PORT: z.coerce.number().int().positive().optional(),
  API_PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  IDENTITY_PROVIDER: z.enum(['fake', 'clerk']).default('fake'),
  // Explicit storage choice. Production must opt in to 'fake' (Railway staging
  // until the real bucket adapter lands); unset defaults to fake outside
  // production. Only 'fake' is implemented so far.
  STORAGE_PROVIDER: z.enum(['fake']).optional(),
  CLERK_SECRET_KEY: z.string().min(1).optional(),
  CLERK_AUTHORIZED_PARTIES: z.string().min(1).optional(),
  // Comma-separated Clerk userIds or emails. Empty = no founder access (deny).
  FOUNDER_ALLOWLIST: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return result.data;
}
