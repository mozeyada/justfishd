import type { AuditEntry, AuditWriterPort } from '../ports/audit-writer.js';

// Stage A stand-in: keeps the newest entries in memory for tests. The real
// append-only audit_log table replaces this in Stage B (TECH-DESIGN §5).
export class FakeAuditWriter implements AuditWriterPort {
  private readonly maxEntries: number;
  readonly entries: AuditEntry[] = [];

  constructor(maxEntries = 100) {
    this.maxEntries = maxEntries;
  }

  write(entry: AuditEntry): Promise<void> {
    this.entries.push(entry);
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }
    return Promise.resolve();
  }
}
