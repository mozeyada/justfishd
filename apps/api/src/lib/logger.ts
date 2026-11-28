import type { Env } from '../env.js';

// pino redact paths: `*.key` matches exactly one level of nesting, never the
// top level, and `**` is not supported (verified against pino 10.4.0), so each
// sensitive field is listed both bare and with the `*.` prefix. Fastify and
// external-adaptor payloads nest at depth 2+, so known payload paths are
// listed explicitly.
const REDACT_PATHS = [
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

export interface LoggerOptions {
  level: string;
  redact: {
    paths: string[];
    censor: string;
  };
  transport?: {
    target: string;
    options: {
      colorize: boolean;
      translateTime: string;
    };
  };
}

export function buildLoggerOptions(env: Env): LoggerOptions {
  const base = {
    level: env.LOG_LEVEL,
    redact: {
      paths: REDACT_PATHS,
      censor: '[REDACTED]',
    },
  };

  if (env.NODE_ENV === 'development') {
    return {
      ...base,
      transport: {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'SYS:standard' },
      },
    };
  }

  return base;
}
