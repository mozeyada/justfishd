import {
  EXPIRE_RESERVATION_DEAD_LETTER,
  EXPIRE_RESERVATION_JOB_NAME,
  EXPIRE_RESERVATION_QUEUE_OPTIONS,
} from '@justfishd/api/dist/adapters/pg-boss-job-queue.js';

export {
  EXPIRE_RESERVATION_DEAD_LETTER,
  EXPIRE_RESERVATION_JOB_NAME,
  EXPIRE_RESERVATION_QUEUE_OPTIONS,
};

export interface ExpireReservationRepositoryPort {
  expireReservation(
    orderId: string,
    now: Date,
  ): Promise<{ status: 'expired' } | { status: 'no_op' }>;
}

export interface ExpireReservationJob {
  id: string;
  name: string;
  data: object;
}

function extractOrderId(data: object): string | undefined {
  if (!('orderId' in data)) {
    return undefined;
  }
  const orderId = (data as { orderId?: unknown }).orderId;
  if (typeof orderId !== 'string' || orderId === '') {
    return undefined;
  }
  return orderId;
}

// Per-order delayed expiry, delivered by the API's send with startAfter
// (TC.3.4) — no cron. A malformed payload is skipped rather than thrown: the
// every-minute sweep is the safety net for anything the queue corrupts, and
// the deadline pin makes a late or duplicated delivery a no-op.
export function expireReservationHandler(
  repository: ExpireReservationRepositoryPort,
  now: () => Date = () => new Date(),
): (jobs: ExpireReservationJob[]) => Promise<number> {
  return async (jobs) => {
    let expired = 0;
    for (const job of jobs) {
      const orderId = extractOrderId(job.data);
      if (orderId === undefined) {
        continue;
      }
      const result = await repository.expireReservation(orderId, now());
      if (result.status === 'expired') {
        expired += 1;
      }
    }
    return expired;
  };
}
