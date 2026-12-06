// Outbound job scheduling (TECH-DESIGN §10): the API only sends; the worker
// registers handlers. Sending is fire-and-forget from the caller's point of
// view — the queue is the delivery guarantee, and every handler is idempotent.
export interface JobQueuePort {
  start(): Promise<void>;
  stop(): Promise<void>;
  scheduleExpireReservation(orderId: string, expiresAt: Date): Promise<void>;
}
