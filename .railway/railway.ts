import { defineRailway, postgres, project, service } from 'railway/iac';

// Railway Infrastructure as Code (docs.railway.com/infrastructure-as-code,
// verified 2026-11-27). Staging environment: Singapore region per V-RAILWAY.
export default defineRailway(() => {
  const db = postgres('postgres', { region: 'asia-southeast1-eqsg3a' });

  const web = service('web', {
    build: 'pnpm turbo build --filter @justfishd/web',
    start: 'pnpm --filter @justfishd/web start',
    healthcheck: '/',
    env: { NODE_ENV: 'production' },
  });

  const api = service('api', {
    build: 'pnpm turbo build --filter @justfishd/api',
    start: 'pnpm --filter @justfishd/api start',
    healthcheck: '/healthz',
    env: { NODE_ENV: 'production', DATABASE_URL: db.env.DATABASE_URL },
  });

  const worker = service('worker', {
    build: 'pnpm turbo build --filter @justfishd/worker',
    start: 'pnpm --filter @justfishd/worker start',
    env: { NODE_ENV: 'production', DATABASE_URL: db.env.DATABASE_URL },
  });

  return project('justfishd', { resources: [web, api, worker, db] });
});
