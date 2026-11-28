import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';

loadDotenv({ path: resolve(import.meta.dirname, '../../../../.env') });

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

import { createDbPool } from './client.js';
import { loadEnv } from '../env.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const pool = createDbPool(env.DATABASE_URL);
  try {
    const db = drizzle(pool);
    // Resolve from this module, not the CWD, so the script works from the repo
    // root and from Railway's start directory alike.
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../../drizzle') });
    process.stdout.write('Migrations applied.\n');
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Migration failed: ${message}\n`);
  process.exitCode = 1;
});
