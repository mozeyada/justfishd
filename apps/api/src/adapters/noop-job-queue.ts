import type { JobQueuePort } from '../ports/job-queue.js';

// Test-environment default: expiry still falls back to the worker's
// every-minute sweep, so dropping the delayed job only loses precision,
// never correctness.
export class NoopJobQueue implements JobQueuePort {
  async start(): Promise<void> {}

  async stop(): Promise<void> {}

  async scheduleExpireReservation(_orderId: string, _expiresAt: Date): Promise<void> {}
}
