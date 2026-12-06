import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env') });

import { PgBoss } from 'pg-boss';

import { createDb, createDbPool } from '@justfishd/api/dist/db/client.js';
import { OrderRepository } from '@justfishd/api/dist/repositories/order-repository.js';
import {
  EXPIRE_RESERVATION_DEAD_LETTER,
  EXPIRE_RESERVATION_JOB_NAME,
  EXPIRE_RESERVATION_QUEUE_OPTIONS,
} from '@justfishd/api/dist/adapters/pg-boss-job-queue.js';

import { loadEnv } from './env.js';
import { errorMessage } from './error-message.js';
import {
  EXPIRE_RESERVATIONS_CRON,
  EXPIRE_RESERVATIONS_JOB_NAME,
  expireReservationsHandler,
} from './jobs/expire-reservations.js';
import { expireReservationHandler } from './jobs/expire-reservation.js';
import { handleBossErrors, startWithRetry } from './start-with-retry.js';

const EXPIRE_RESERVATIONS_DEAD_LETTER = `${EXPIRE_RESERVATIONS_JOB_NAME}_dl`;

async function main(): Promise<void> {
  const env = loadEnv();
  const pool = createDbPool(env.DATABASE_URL);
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
    await pool.end();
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
  try {
    await startWithRetry(boss, (message) => {
      process.stderr.write(`${message}\n`);
    });
    // pg-boss 12 requires the queue rows to exist before workers poll them or
    // a schedule can reference them (FK), so both are created after start.
    // The dead-letter queue comes first: the job queue references it by FK.
    await boss.createQueue(EXPIRE_RESERVATIONS_DEAD_LETTER);
    await boss.createQueue(EXPIRE_RESERVATIONS_JOB_NAME, {
      retryLimit: 3,
      retryDelay: 30,
      retryBackoff: true,
      deadLetter: EXPIRE_RESERVATIONS_DEAD_LETTER,
    });
    await boss.work<object, number>(
      EXPIRE_RESERVATIONS_JOB_NAME,
      expireReservationsHandler(new OrderRepository(createDb(pool))),
    );
    await boss.schedule(EXPIRE_RESERVATIONS_JOB_NAME, EXPIRE_RESERVATIONS_CRON);
    // Per-order delayed expiry (TC.3.4): the API sends jobs with startAfter
    // and the worker consumes them. No cron — the sweep above is the safety
    // net for anything the queue loses. The shared queue options keep the
    // api and worker agreeing on the queue row regardless of who created it.
    await boss.createQueue(EXPIRE_RESERVATION_DEAD_LETTER);
    await boss.createQueue(EXPIRE_RESERVATION_JOB_NAME, EXPIRE_RESERVATION_QUEUE_OPTIONS);
    await boss.work<object, number>(
      EXPIRE_RESERVATION_JOB_NAME,
      expireReservationHandler(new OrderRepository(createDb(pool))),
    );
  } catch (error: unknown) {
    try {
      await boss.stop({ graceful: true });
    } catch (stopError: unknown) {
      process.stderr.write(`Worker cleanup failed: ${errorMessage(stopError)}\n`);
    }
    await pool.end();
    throw error;
  }
  process.stdout.write(
    'Worker started; expire_reservations sweep runs every minute and expire_reservation jobs are consumed.\n',
  );
}

main().catch((error: unknown) => {
  process.stderr.write(`Worker failed: ${errorMessage(error)}\n`);
  // A failed bootstrap must not leave pg-boss pollers keeping the process alive.
  process.exit(1);
});
