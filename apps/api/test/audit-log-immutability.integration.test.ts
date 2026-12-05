import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import * as schema from '../src/db/schema.js';
import { PostgresAuditWriter } from '../src/adapters/postgres-audit-writer.js';

loadDotenv({ path: resolve(import.meta.dirname, '../../../.env') });

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

const describeWithDb = TEST_DATABASE_URL ? describe : describe.skip;

// A-12: migration 0006 makes audit_log append-only at the database level —
// the triggers raise for every role, including the table owner, so the audit
// trail cannot be altered through the application's own database role.
describeWithDb('audit_log immutability (real Postgres)', () => {
  let pool: Pool;
  let writer: PostgresAuditWriter;

  beforeAll(async () => {
    pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 5 });
    const db = drizzle(pool, { schema });
    await migrate(db, { migrationsFolder: resolve(import.meta.dirname, '../drizzle') });
    writer = new PostgresAuditWriter(db);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('still accepts inserts through the audit writer', async () => {
    await expect(
      writer.write({
        actorId: 'fake_user_zee',
        actorEmail: 'zee@example.com',
        role: 'founder',
        action: 'founder_access_granted',
        target: '/t',
        entityType: null,
        entityId: null,
        before: null,
        after: null,
        requestId: 'immutability-insert',
        ip: '127.0.0.1',
        at: new Date(),
      }),
    ).resolves.toBeUndefined();
  });

  it('rejects UPDATE, DELETE and TRUNCATE on audit_log', async () => {
    await expect(pool.query('UPDATE audit_log SET action = $1', ['tampered'])).rejects.toThrow(
      /append-only/,
    );
    await expect(pool.query('DELETE FROM audit_log')).rejects.toThrow(/append-only/);
    await expect(pool.query('TRUNCATE TABLE audit_log')).rejects.toThrow(/append-only/);
  });
});
