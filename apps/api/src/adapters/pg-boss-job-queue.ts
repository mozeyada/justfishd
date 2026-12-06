import { PgBoss } from 'pg-boss';

import type { JobQueuePort } from '../ports/job-queue.js';

export const EXPIRE_RESERVATION_JOB_NAME = 'expire_reservation';
export const EXPIRE_RESERVATION_DEAD_LETTER = `${EXPIRE_RESERVATION_JOB_NAME}_dl`;

// Mirrors the expire_reservations queue policy so both services agree on the
// queue row regardless of which one creates it first (pg-boss 12 requires
// queues to exist before send, and createQueue is idempotent).
export const EXPIRE_RESERVATION_QUEUE_OPTIONS = {
  retryLimit: 3,
  retryDelay: 30,
  retryBackoff: true,
  deadLetter: EXPIRE_RESERVATION_DEAD_LETTER,
} as const;

// Sends only (TECH-DESIGN §10): the API enqueues the per-order expiry and the
// worker consumes it. start() fails closed — if the queue cannot be reached
// at boot, no orders can be created until it is.
export class PgBossJobQueue implements JobQueuePort {
  private readonly boss: PgBoss;

  constructor(connectionString: string) {
    this.boss = new PgBoss({ connectionString, application_name: 'justfishd-api' });
  }

  async start(): Promise<void> {
    await this.boss.start();
    await this.boss.createQueue(EXPIRE_RESERVATION_DEAD_LETTER);
    await this.boss.createQueue(EXPIRE_RESERVATION_JOB_NAME, EXPIRE_RESERVATION_QUEUE_OPTIONS);
  }

  async stop(): Promise<void> {
    await this.boss.stop({ graceful: true });
  }

  async scheduleExpireReservation(orderId: string, expiresAt: Date): Promise<void> {
    // JobOptions.startAfter accepts integer seconds (delay) or a UTC Date;
    // the delay form keeps delivery independent of clock drift between the
    // API and the database.
    const delaySeconds = Math.max(1, Math.ceil((expiresAt.getTime() - Date.now()) / 1000));
    await this.boss.send(EXPIRE_RESERVATION_JOB_NAME, { orderId }, { startAfter: delaySeconds });
  }
}
