import type { Pool } from 'pg';

export class HealthRepository {
  constructor(private readonly pool: Pool) {}

  async ping(): Promise<boolean> {
    try {
      await this.pool.query('SELECT 1');
      return true;
    } catch {
      // Readiness is a boolean, not an exception: report unhealthy so the
      // health route can answer 503 without crashing the probe.
      return false;
    }
  }
}
