import { Client } from 'pg';

const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const result = await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'drizzle'");
  if (result.rows.length === 0) {
    throw new Error('drizzle migrations table missing');
  }
  process.stdout.write(`drizzle tables: ${result.rows.map((row) => row.tablename).join(', ')}\n`);
} finally {
  await client.end();
}
