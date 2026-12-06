import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env') });

import { PgBoss } from 'pg-boss';

import { loadEnv } from './env.js';
import { errorMessage } from './error-message.js';
import { handleBossErrors, startWithRetry } from './start-with-retry.js';

async function main(): Promise<void> {
  const env = loadEnv();
  const boss = new PgBoss({
    connectionString: env.DATABASE_URL,
    application_name: 'justfishd-worker',
  });

  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    process.stdout.write(`Received ${signal}; stopping worker.\n`);
    try {
      await boss.stop({ graceful: true });
    } catch (error: unknown) {
      process.stderr.write(`Worker stop failed: ${errorMessage(error)}\n`);
      process.exitCode = 1;
    }
  };
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  handleBossErrors(boss, (message) => {
    process.stderr.write(`${message}\n`);
  });
  await startWithRetry(boss, (message) => {
    process.stderr.write(`${message}\n`);
  });
  // Business jobs arrive in Stage C+; TECH-DESIGN §6 lists the job catalogue.
  process.stdout.write('Worker started; no jobs registered yet.\n');
}

main().catch((error: unknown) => {
  process.stderr.write(`Worker failed: ${errorMessage(error)}\n`);
  process.exitCode = 1;
});
