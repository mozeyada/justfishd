import type { Role } from '@justfishd/domain';

export type AuditAction =
  | 'founder_access_granted'
  | 'founder_access_denied'
  | 'seller_approved'
  | 'seller_rejected'
  | 'seller_paused'
  | 'seller_resumed'
  | 'seller_document_viewed'
  | 'seller_cancellation_policy_updated'
  | 'seller_application_created'
  | 'seller_application_updated'
  | 'seller_application_submitted'
  | 'pickup_point_approved'
  | 'pickup_point_deactivated'
  | 'pickup_point_linked'
  | 'listing_published'
  | 'listing_publish_blocked'
  | 'listing_closed'
  | 'listing_cancelled'
  | 'species_created'
  | 'species_updated'
  | 'order_created'
  | 'order_status_changed';

// Mirrors the audit_log columns (TECH-DESIGN §5.1) plus `target`, the route
// the actor tried to reach.
export interface AuditEntry {
  actorId: string;
  actorEmail: string;
  role: Role;
  action: AuditAction;
  target: string;
  entityType: string | null;
  entityId: string | null;
  before: unknown;
  after: unknown;
  requestId: string;
  ip: string;
  at: Date;
}

// Append-only audit sink (D-08 compensating control for deferred MFA).
// buildApp wires the real Postgres-backed writer over the audit_log table
// (TB.2); tests inject the in-memory fake through the DI seam.
export interface AuditWriterPort {
  write(entry: AuditEntry): Promise<void>;
}
