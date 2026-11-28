import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env') });

import { PgBoss } from 'pg-boss';

import { loadEnv } from './env.js';

function errorMessage(error: unknown): string {
  if (error instanceof AggregateError) {
    const causes = error.errors
      .map((cause) => (cause instanceof Error ? cause.message : String(cause)))
      .join('; ');
    return causes !== '' ? causes : error.name;
  }
  if (error instanceof Error && error.message !== '') {
    return error.message;
  }
  if (error instanceof Error) {
    return error.name;
  }
  return String(error);
}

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

  await boss.start();
  // Business jobs arrive in Stage C+; TECH-DESIGN §6 lists the job catalogue.
  process.stdout.write('Worker started; no jobs registered yet.\n');
}

main().catch((error: unknown) => {
  process.stderr.write(`Worker failed: ${errorMessage(error)}\n`);
  process.exitCode = 1;
});
