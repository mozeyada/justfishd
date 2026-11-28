import type { Db } from '../db/client.js';
import { auditLog } from '../db/schema.js';
import type { AuditEntry, AuditWriterPort } from '../ports/audit-writer.js';

export class PostgresAuditWriter implements AuditWriterPort {
  constructor(private readonly db: Db) {}

  async write(entry: AuditEntry): Promise<void> {
    await this.db.insert(auditLog).values({
      actorId: entry.actorId,
      actorEmail: entry.actorEmail,
      role: entry.role,
      action: entry.action,
      target: entry.target,
      entityType: entry.entityType,
      entityId: entry.entityId,
      before: entry.before,
      after: entry.after,
      requestId: entry.requestId,
      ip: entry.ip,
    });
  }
}
