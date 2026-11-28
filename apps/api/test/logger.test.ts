import { Writable } from 'node:stream';

import pino from 'pino';
import { describe, expect, it } from 'vitest';

import type { Env } from '../src/env.js';
import { buildLoggerOptions } from '../src/lib/logger.js';

const baseEnv: Env = {
  DATABASE_URL: 'postgres://user:pass@localhost:5432/db',
  API_PORT: 4000,
  LOG_LEVEL: 'info',
  NODE_ENV: 'production',
  IDENTITY_PROVIDER: 'fake',
};

function captureStream(): { chunks: string[]; stream: Writable } {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk: unknown, _encoding: BufferEncoding, callback: (error?: Error | null) => void) {
      chunks.push(String(chunk));
      callback();
    },
  });
  return { chunks, stream };
}

const secrets = [
  'hunter2',
  'buyer@example.com',
  '4242424242424242',
  'tok-abc',
  'key-1',
  'pickup-xyz',
  'order-xyz',
];

describe('buildLoggerOptions', () => {
  it('sets the configured log level', () => {
    expect(buildLoggerOptions(baseEnv)).toMatchObject({ level: 'info' });
  });

  it('redacts credentials and personal data with [REDACTED]', () => {
    const options = buildLoggerOptions(baseEnv);
    expect(options.redact.censor).toBe('[REDACTED]');
    const requiredPaths = [
      'req.headers.authorization',
      'req.headers.cookie',
      'req.headers["x-api-key"]',
      'res.headers["set-cookie"]',
      'req.body.email',
      'req.body.phone',
      'req.body.password',
      'req.body.token',
      'err.config.headers.authorization',
      'password',
      '*.password',
      'token',
      '*.token',
      'secret',
      '*.secret',
      'apiKey',
      '*.apiKey',
      'cardNumber',
      '*.cardNumber',
      'cvc',
      '*.cvc',
      'email',
      '*.email',
      'phone',
      '*.phone',
      'pickupToken',
      '*.pickupToken',
      'orderToken',
      '*.orderToken',
    ];
    for (const path of requiredPaths) {
      expect(options.redact.paths).toContain(path);
    }
  });

  it('uses pino-pretty transport only in development', () => {
    expect(buildLoggerOptions({ ...baseEnv, NODE_ENV: 'development' })).toMatchObject({
      transport: {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'SYS:standard' },
      },
    });
    expect(buildLoggerOptions(baseEnv)).not.toHaveProperty('transport');
  });
});

describe('buildLoggerOptions applied to a real pino instance', () => {
  it('censors sensitive values in serialized output', async () => {
    const { chunks, stream } = captureStream();
    const logger = pino({ ...buildLoggerOptions(baseEnv) }, stream);
    logger.info(
      {
        password: 'hunter2',
        email: 'buyer@example.com',
        cardNumber: '4242424242424242',
        token: 'tok-abc',
        apiKey: 'key-1',
        pickupToken: 'pickup-xyz',
        orderToken: 'order-xyz',
        user: { password: 'deep-pass', email: 'nested@example.com' },
        req: {
          headers: { authorization: 'Bearer header-secret' },
          body: { email: 'body@example.com', phone: '0412345678' },
        },
      },
      'sensitive test',
    );
    await new Promise((resolve) => setImmediate(resolve));

    const output = chunks.join('');
    expect(output).toContain('[REDACTED]');
    const allSecrets = [
      ...secrets,
      'deep-pass',
      'nested@example.com',
      'header-secret',
      'body@example.com',
      '0412345678',
    ];
    for (const secret of allSecrets) {
      expect(output).not.toContain(secret);
    }
  });
});
