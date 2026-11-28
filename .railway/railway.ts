import { defineRailway, postgres, project, service } from 'railway/iac';

// Railway Infrastructure as Code (docs.railway.com/infrastructure-as-code,
// verified 2026-11-27). Staging environment: Singapore region per V-RAILWAY.
export default defineRailway(() => {
  const db = postgres('postgres', { region: 'asia-southeast1-eqsg3a' });

  const web = service('web', {
    build: 'pnpm --filter @justfishd/web build',
    start: 'pnpm --filter @justfishd/web start',
    healthcheck: '/',
    env: { NODE_ENV: 'production' },
  });

  const api = service('api', {
    build: 'pnpm --filter @justfishd/api build',
    start: 'pnpm --filter @justfishd/api start',
    healthcheck: '/healthz',
    env: { NODE_ENV: 'production', DATABASE_URL: db.env.DATABASE_URL },
  });

  const worker = service('worker', {
    build: 'pnpm --filter @justfishd/worker build',
    start: 'pnpm --filter @justfishd/worker start',
    env: { NODE_ENV: 'production', DATABASE_URL: db.env.DATABASE_URL },
  });

  return project('justfishd', { resources: [web, api, worker, db] });
});
