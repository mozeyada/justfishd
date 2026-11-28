import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import type { NextConfig } from 'next';

// Turborepo runs package scripts with the package directory as CWD, so
// Next.js's built-in env loading never sees the repo-root .env. Load it here,
// before config evaluation, so NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY is inlined
// and CLERK_SECRET_KEY is visible to the proxy.
loadDotenv({ path: resolve(process.cwd(), '../../.env') });

const nextConfig: NextConfig = {
  reactStrictMode: true,
};

export default nextConfig;
