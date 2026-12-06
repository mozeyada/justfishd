export const EXPIRE_RESERVATIONS_JOB_NAME = 'expire_reservations';
export const EXPIRE_RESERVATIONS_CRON = '* * * * *';

export interface ExpiryRepositoryPort {
  expireExpiredReservations(now: Date): Promise<number>;
}

export interface ExpiryJob {
  id: string;
  name: string;
  data: object;
}

// Every-minute sweep (TECH-DESIGN §10). The repository's conditional
// payment_pending -> expired status pin makes repeated runs safe; the
// delayed-per-order schedule arrives with payment-intent expiry (TC.2).
export function expireReservationsHandler(
  repository: ExpiryRepositoryPort,
  now: () => Date = () => new Date(),
): (jobs: ExpiryJob[]) => Promise<number> {
  return (_jobs) => repository.expireExpiredReservations(now());
}
