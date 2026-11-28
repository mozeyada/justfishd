export interface AuditEntry {
  actorId: string;
  actorEmail: string;
  action: 'founder_access_granted' | 'founder_access_denied';
  // Route path the actor tried to reach (e.g. '/v1/admin/probe').
  target: string;
  requestId: string;
  ip: string;
  at: Date;
}

// Append-only audit sink. Stage A: in-memory fake; the real Postgres-backed
// writer replaces it when the audit_log table arrives with the Stage B schema.
export interface AuditWriterPort {
  write(entry: AuditEntry): Promise<void>;
}
