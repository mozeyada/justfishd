import { z } from 'zod';

const BUCKET_VARIABLES = [
  'BUCKET_ENDPOINT',
  'BUCKET_REGION',
  'BUCKET_NAME',
  'BUCKET_ACCESS_KEY_ID',
  'BUCKET_SECRET_ACCESS_KEY',
] as const;

const envSchema = z
  .object({
    DATABASE_URL: z.string().min(1),
    // Railway injects PORT for web-facing services; API_PORT covers local/dev.
    PORT: z.coerce.number().int().positive().optional(),
    API_PORT: z.coerce.number().int().positive().default(4000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    IDENTITY_PROVIDER: z.enum(['fake', 'clerk']).default('fake'),
    // Explicit storage choice. Production must opt in explicitly (A-04); 'fake'
    // is the in-memory provider (staging until the bucket adapter lands), 's3'
    // the Railway Bucket adapter (B-01, V-BUCKET evidence).
    STORAGE_PROVIDER: z.enum(['fake', 's3']).optional(),
    // Stage C runs the fake payment provider; 'stripe' exists so production
    // fails closed at startup until Stage D ships the real adapter.
    PAYMENT_PROVIDER: z.enum(['fake', 'stripe']).optional(),
    BUCKET_ENDPOINT: z.string().min(1).optional(),
    BUCKET_REGION: z.string().min(1).optional(),
    BUCKET_NAME: z.string().min(1).optional(),
    BUCKET_ACCESS_KEY_ID: z.string().min(1).optional(),
    BUCKET_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    CLERK_SECRET_KEY: z.string().min(1).optional(),
    CLERK_AUTHORIZED_PARTIES: z.string().min(1).optional(),
    // Comma-separated browser origins allowed to call the API (V-CORS). Exact
    // matches only; production must set it explicitly or startup fails (app.ts).
    CORS_ALLOWED_ORIGINS: z.string().min(1).optional(),
    // Comma-separated Clerk userIds or emails. Empty = no founder access (deny).
    FOUNDER_ALLOWLIST: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    if (env.STORAGE_PROVIDER === 's3') {
      for (const key of BUCKET_VARIABLES) {
        if (env[key] === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${key} is required when STORAGE_PROVIDER=s3`,
            path: [key],
          });
        }
      }
    }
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
