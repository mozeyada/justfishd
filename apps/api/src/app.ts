import type { IncomingMessage, Server, ServerResponse } from 'node:http';

import Fastify from 'fastify';
import type { FastifyBaseLogger, FastifyError, FastifyInstance } from 'fastify';
import fastifyCors from '@fastify/cors';
import { fastifySwagger } from '@fastify/swagger';
import fastifyRateLimit from '@fastify/rate-limit';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';

import { AppError } from '@justfishd/contracts';
import {
  DOCUMENT_MAX_BYTES,
  DOCUMENT_MIME_TYPES,
  PHOTO_MAX_BYTES,
  PHOTO_MIME_TYPES,
} from '@justfishd/domain';

import { ClerkIdentityProvider } from './adapters/clerk-identity-provider.js';
import { FakeIdentityProvider } from './adapters/fake-identity-provider.js';
import { FakePaymentProvider } from './adapters/fake-payment-provider.js';
import { FakeStorageProvider } from './adapters/fake-storage-provider.js';
import { NoopJobQueue } from './adapters/noop-job-queue.js';
import { PgBossJobQueue } from './adapters/pg-boss-job-queue.js';
import { createS3StorageProvider } from './adapters/s3-storage-provider.js';
import { PostgresAuditWriter } from './adapters/postgres-audit-writer.js';
import { createDb, createDbPool } from './db/client.js';
import type { Env } from './env.js';
import { buildLoggerOptions } from './lib/logger.js';
import { generateRequestId, isValidRequestId } from './lib/request-id.js';
import { registerAuth } from './plugins/auth.js';
import type { AuditWriterPort } from './ports/audit-writer.js';
import type { IdentityProviderPort } from './ports/identity-provider.js';
import type { JobQueuePort } from './ports/job-queue.js';
import type { PaymentProviderPort } from './ports/payment-provider.js';
import type { StorageProviderPort } from './ports/storage-provider.js';
import { HealthRepository } from './repositories/health-repository.js';
import { ListingRepository } from './repositories/listing-repository.js';
import { OrderRepository } from './repositories/order-repository.js';
import { PaymentsRepository } from './repositories/payments-repository.js';
import { PickupPointRepository } from './repositories/pickup-point-repository.js';
import { SellerAdminRepository } from './repositories/seller-admin-repository.js';
import { SellerApplicationRepository } from './repositories/seller-application-repository.js';
import { SellerDocumentRepository } from './repositories/seller-document-repository.js';
import { SellerProfileRepository } from './repositories/seller-profile-repository.js';
import { SpeciesRepository } from './repositories/species-repository.js';
import { PostgresSellerMembershipRepository } from './repositories/seller-membership-repository.js';
import { adminPickupPointRoutes } from './routes/admin-pickup-points.js';
import { adminSellerRoutes } from './routes/admin-sellers.js';
import { adminSpeciesRoutes } from './routes/admin-species.js';
import { healthRoutes } from './routes/health.js';
import { listingRoutes } from './routes/listings.js';
import { orderRoutes } from './routes/orders.js';
import { paymentRoutes } from './routes/payments.js';
import { pickupPointRoutes } from './routes/pickup-points.js';
import { sellerDocumentRoutes } from './routes/seller-documents.js';
import { sellerApplicationRoutes } from './routes/seller-application.js';
import { sellerEligibilityRoutes } from './routes/seller-eligibility.js';
import { sellerListingRoutes } from './routes/seller-listings.js';
import { sellerPickupPointRoutes } from './routes/seller-pickup-points.js';
import { sellerProfileRoutes } from './routes/seller-profile.js';
import { speciesRoutes } from './routes/species.js';
import { uploadRoutes } from './routes/uploads.js';
import { DocumentUploadService } from './services/document-upload-service.js';
import type { DocumentUploadServicePort } from './services/document-upload-service.js';
import { HealthService } from './services/health-service.js';
import { ListingService } from './services/listing-service.js';
import type { ListingServicePort, SellerAccountResolverPort } from './services/listing-service.js';
import { OrderService } from './services/order-service.js';
import type { OrderServicePort } from './services/order-service.js';
import { PaymentService } from './services/payment-service.js';
import type { PaymentServicePort } from './services/payment-service.js';
import { PhotoProcessingService } from './services/photo-processing-service.js';
import { PhotoUploadService } from './services/photo-upload-service.js';
import type { PhotoUploadServicePort } from './services/photo-upload-service.js';
import { PickupPointService } from './services/pickup-point-service.js';
import type { PickupPointServicePort } from './services/pickup-point-service.js';
import { ProfileService } from './services/profile-service.js';
import type { ProfileServicePort } from './services/profile-service.js';
import { parseFounderAllowlist, RoleResolver } from './services/role-resolver.js';
import type { SellerMembershipRepositoryPort } from './services/role-resolver.js';
import { SellerAdminService } from './services/seller-admin-service.js';
import type { SellerAdminServicePort } from './services/seller-admin-service.js';
import { SellerApplicationService } from './services/seller-application-service.js';
import type { SellerApplicationServicePort } from './services/seller-application-service.js';
import { SellerDocumentService } from './services/seller-document-service.js';
import type { SellerDocumentServicePort } from './services/seller-document-service.js';
import { SellerEligibilityService } from './services/seller-eligibility-service.js';
import type { SellerEligibilityServicePort } from './services/seller-eligibility-service.js';
import { SpeciesService } from './services/species-service.js';
import type { SpeciesServicePort } from './services/species-service.js';

export type AppInstance = FastifyInstance<
  Server,
  IncomingMessage,
  ServerResponse,
  FastifyBaseLogger,
  ZodTypeProvider
>;

declare module 'fastify' {
  interface FastifyInstance {
    roleResolver: RoleResolver;
    auditWriter: AuditWriterPort;
    sellerAccountResolver: SellerAccountResolverPort;
  }
}

function requestIdGenerator(request: IncomingMessage): string {
  const incoming = request.headers['x-request-id'];
  const candidate = Array.isArray(incoming) ? incoming[0] : incoming;
  if (candidate !== undefined && isValidRequestId(candidate)) {
    return candidate;
  }
  return generateRequestId();
}

function isValidationError(error: unknown): error is FastifyError {
  return typeof error === 'object' && error !== null && 'validation' in error;
}

const PUBLIC_PATHS = [
  '/healthz',
  '/readyz',
  '/v1/pickup-points',
  '/v1/species',
  '/v1/listings',
  '/v1/listings/:listingId',
  '/v1/listings/:listingId/photo',
] as const;

export interface BuildAppOptions {
  identityProvider?: IdentityProviderPort;
  sellerMembership?: SellerMembershipRepositoryPort;
  sellerAccountResolver?: SellerAccountResolverPort;
  auditWriter?: AuditWriterPort;
  storageProvider?: StorageProviderPort;
  sellerAdminService?: SellerAdminServicePort;
  sellerApplicationService?: SellerApplicationServicePort;
  pickupPointService?: PickupPointServicePort;
  photoUploadService?: PhotoUploadServicePort;
  listingService?: ListingServicePort;
  orderService?: OrderServicePort;
  paymentService?: PaymentServicePort;
  speciesService?: SpeciesServicePort;
  profileService?: ProfileServicePort;
  documentService?: SellerDocumentServicePort;
  eligibilityService?: SellerEligibilityServicePort;
  documentUploadService?: DocumentUploadServicePort;
  jobQueue?: JobQueuePort;
  // Tests inject tiny limits; production uses the defaults below (A-11).
  rateLimit?: { max?: number; timeWindow?: number };
}

function createIdentityProvider(env: Env): IdentityProviderPort {
  if (env.IDENTITY_PROVIDER === 'clerk') {
    if (env.CLERK_SECRET_KEY === undefined) {
      throw new Error('CLERK_SECRET_KEY is required when IDENTITY_PROVIDER=clerk');
    }
    if (env.CLERK_AUTHORIZED_PARTIES === undefined) {
      throw new Error('CLERK_AUTHORIZED_PARTIES is required when IDENTITY_PROVIDER=clerk');
    }
    return new ClerkIdentityProvider({
      secretKey: env.CLERK_SECRET_KEY,
      authorizedParties: env.CLERK_AUTHORIZED_PARTIES.split(',')
        .map((party) => party.trim())
        .filter((party) => party !== ''),
    });
  }
  if (env.NODE_ENV === 'production') {
    throw new Error('IDENTITY_PROVIDER=fake is not allowed in production');
  }
  return new FakeIdentityProvider();
}

// Storage must be chosen explicitly in production (A-04): 's3' boots the
// Railway Bucket adapter (B-01); 'fake' is an explicit opt-in (in-memory,
// loses uploads on restart). Anything else fails closed at startup.
function createStorageProvider(env: Env): StorageProviderPort {
  switch (env.STORAGE_PROVIDER) {
    case 's3':
      return createS3StorageProvider(env);
    case 'fake':
      return new FakeStorageProvider();
    case undefined:
      if (env.NODE_ENV === 'production') {
        throw new Error(
          'STORAGE_PROVIDER must be set explicitly in production: "s3" for the Railway Bucket, or "fake" to opt into the in-memory provider',
        );
      }
      return new FakeStorageProvider();
  }
}

// Stage C runs the fake payment provider; production must set the variable
// explicitly and 'stripe' fails closed until the Stage D adapter exists.
function createPaymentProvider(env: Env, payments: PaymentsRepository): PaymentProviderPort {
  switch (env.PAYMENT_PROVIDER) {
    case 'fake':
      return new FakePaymentProvider(payments);
    case 'stripe':
      throw new Error('PAYMENT_PROVIDER=stripe is not available until Stage D');
    case undefined:
      if (env.NODE_ENV === 'production') {
        throw new Error(
          'PAYMENT_PROVIDER must be set explicitly in production: "fake" to opt into the Stage-C provider, or "stripe" from Stage D',
        );
      }
      return new FakePaymentProvider(payments);
  }
}

// Tests inject a recording fake; every other environment uses the real
// pg-boss queue (the delayed expiry job is the point of TC.3.4, so dropping
// it silently outside tests would defeat the feature).
function createJobQueue(env: Env): JobQueuePort {
  if (env.NODE_ENV === 'test') {
    return new NoopJobQueue();
  }
  return new PgBossJobQueue(env.DATABASE_URL);
}

// V-CORS: exact-match origin allow-list. Production refuses to boot without
// an explicit CORS_ALLOWED_ORIGINS (fail closed, same pattern as the storage
// and payment providers); non-production defaults to the local web dev server.
function parseCorsOrigins(env: Env): Set<string> {
  if (env.NODE_ENV === 'production' && env.CORS_ALLOWED_ORIGINS === undefined) {
    throw new Error('CORS_ALLOWED_ORIGINS must be set explicitly in production');
  }
  const raw = env.CORS_ALLOWED_ORIGINS ?? 'http://localhost:3000';
  return new Set(
    raw
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin !== ''),
  );
}

export async function buildApp(env: Env, options: BuildAppOptions = {}): Promise<AppInstance> {
  const identityProvider = options.identityProvider ?? createIdentityProvider(env);
  const app = Fastify({
    logger: buildLoggerOptions(env),
    genReqId: requestIdGenerator,
    // Railway's front proxy terminates TLS and sets X-Forwarded-For; trust
    // it so audit logs record the real client IP (A-07).
    trustProxy: true,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      reply.status(error.statusCode).send({
        code: error.code,
        message: error.message,
        requestId: request.id,
        ...(error.details !== undefined ? { details: error.details } : {}),
      });
      return;
    }

    if (isValidationError(error) && error.validation !== undefined) {
      reply.status(400).send({
        code: 'VALIDATION_FAILED',
        message: 'Request validation failed',
        requestId: request.id,
        details: error.validation,
      });
      return;
    }

    // Content-type-parser failures (oversized raw photo bodies, unsupported
    // media types, malformed JSON) surface as typed client errors instead of
    // a 500; the parser's own status code is preserved.
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      typeof error.code === 'string' &&
      error.code.startsWith('FST_ERR_CTP_')
    ) {
      const statusCode =
        'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 400;
      const message =
        statusCode === 415
          ? 'Unsupported media type'
          : statusCode === 413
            ? 'Request body too large'
            : 'Invalid request body';
      reply.status(statusCode).send({
        code: 'VALIDATION_FAILED',
        message,
        requestId: request.id,
      });
      return;
    }

    request.log.error({ err: error }, 'unhandled error');
    reply.status(500).send({
      code: 'INTERNAL',
      message: 'Internal server error',
      requestId: request.id,
    });
  });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      code: 'NOT_FOUND',
      message: 'Route not found',
      requestId: request.id,
    });
  });

  // V-CORS (TC.3.5): browser-to-API calls. Registered before auth so the
  // plugin's onRequest hook answers OPTIONS preflight first — Fastify skips
  // the remaining onRequest hooks (auth included) once the reply is sent,
  // and the real request is still authenticated. Never registered with no
  // options: the plugin default is origin '*', which allows any origin.
  const corsAllowedOrigins = parseCorsOrigins(env);
  await app.register(fastifyCors, {
    origin: (origin, callback) => {
      callback(null, origin === undefined || corsAllowedOrigins.has(origin));
    },
    allowedHeaders: ['content-type', 'authorization', 'idempotency-key', 'x-request-id'],
  });

  registerAuth(app, { identityProvider, publicPaths: PUBLIC_PATHS });

  // A-11: per-IP rate limiting. Every route gets the global default; the two
  // upload routes declare a stricter per-route config. The plugin sets the
  // limit headers and throws the errorResponseBuilder result, so the builder
  // throws our typed AppError — the shared error handler below then emits the
  // standard RATE_LIMITED envelope (the plugin's default builder returns a
  // plain object, which would fall through to a 500). Evidence: V-RATE-LIMIT.
  await app.register(fastifyRateLimit, {
    max: options.rateLimit?.max ?? 300,
    timeWindow: options.rateLimit?.timeWindow ?? 60_000,
    errorResponseBuilder: (_request, context) => {
      throw new AppError('RATE_LIMITED', `Rate limit exceeded, retry in ${context.after}`);
    },
  });

  // Photo uploads arrive as raw image bodies (no multipart dependency — rule
  // 11). A small slack above the domain cap so the service owns the exact
  // limit; the parser rejects anything beyond it with a 413.
  for (const mime of PHOTO_MIME_TYPES) {
    app.addContentTypeParser(
      mime,
      { parseAs: 'buffer', bodyLimit: PHOTO_MAX_BYTES + 1024 },
      (_request, body, done) => {
        done(null, body);
      },
    );
  }

  // Evidence documents follow the same raw-body pattern into the private
  // bucket (TB.5). image/jpeg and image/png parsers are already registered
  // above with the same 10 MB limit; only pdf needs its own.
  for (const mime of DOCUMENT_MIME_TYPES.filter(
    (candidate) => !(PHOTO_MIME_TYPES as readonly string[]).includes(candidate),
  )) {
    app.addContentTypeParser(
      mime,
      { parseAs: 'buffer', bodyLimit: DOCUMENT_MAX_BYTES + 1024 },
      (_request, body, done) => {
        done(null, body);
      },
    );
  }

  const pool = createDbPool(env.DATABASE_URL);
  const db = createDb(pool);

  // The outbound job queue (TC.3.4) starts before any route can enqueue; a
  // queue that cannot start fails the whole boot (fail closed).
  const jobQueue = options.jobQueue ?? createJobQueue(env);
  await jobQueue.start();
  app.addHook('onClose', async () => {
    await jobQueue.stop();
  });

  // One Postgres membership repository backs both role resolution and
  // seller-account lookup (audit Medium 2c: uploads must resolve the
  // caller's seller account, not just their role).
  const postgresMembership = new PostgresSellerMembershipRepository(db);
  const sellerMembership = options.sellerMembership ?? postgresMembership;
  app.decorate(
    'roleResolver',
    new RoleResolver(sellerMembership, parseFounderAllowlist(env.FOUNDER_ALLOWLIST)),
  );
  app.decorate('sellerAccountResolver', options.sellerAccountResolver ?? postgresMembership);

  const auditWriter = options.auditWriter ?? new PostgresAuditWriter(db);
  app.decorate('auditWriter', auditWriter);

  const storageProvider = options.storageProvider ?? createStorageProvider(env);

  app.decorate(
    'sellerAdminService',
    options.sellerAdminService ??
      new SellerAdminService(new SellerAdminRepository(db), auditWriter, storageProvider),
  );

  app.decorate(
    'sellerApplicationService',
    options.sellerApplicationService ??
      new SellerApplicationService(
        new SellerApplicationRepository(db),
        new PostgresSellerMembershipRepository(db),
        auditWriter,
      ),
  );

  app.decorate(
    'pickupPointService',
    options.pickupPointService ??
      new PickupPointService(
        new PickupPointRepository(db),
        auditWriter,
        new PostgresSellerMembershipRepository(db),
      ),
  );

  app.decorate(
    'photoUploadService',
    options.photoUploadService ??
      new PhotoUploadService(storageProvider, new PhotoProcessingService()),
  );

  app.decorate(
    'listingService',
    options.listingService ??
      new ListingService(
        new ListingRepository(db),
        auditWriter,
        new PostgresSellerMembershipRepository(db),
        new SellerDocumentRepository(db),
        storageProvider,
      ),
  );

  app.decorate(
    'speciesService',
    options.speciesService ?? new SpeciesService(new SpeciesRepository(db), auditWriter),
  );

  app.decorate(
    'orderService',
    options.orderService ?? new OrderService(new OrderRepository(db), auditWriter, jobQueue),
  );

  const paymentsRepository = new PaymentsRepository(db);
  const paymentProvider = createPaymentProvider(env, paymentsRepository);
  const paymentService =
    options.paymentService ??
    new PaymentService(new OrderRepository(db), paymentsRepository, paymentProvider);
  // Verified provider events (simulated by the fake, webhooks from Stage D)
  // settle payments and orders; the listener runs inside the pay request so
  // failures surface to the caller instead of being dropped.
  paymentProvider.onEvent(async (event) => {
    await paymentService.handleEvent(event);
  });
  app.decorate('paymentService', paymentService);

  app.decorate(
    'profileService',
    options.profileService ??
      new ProfileService(
        new SellerProfileRepository(db),
        new PostgresSellerMembershipRepository(db),
      ),
  );

  app.decorate(
    'documentService',
    options.documentService ??
      new SellerDocumentService(
        new PostgresSellerMembershipRepository(db),
        new SellerDocumentRepository(db),
        storageProvider,
      ),
  );

  app.decorate(
    'eligibilityService',
    options.eligibilityService ??
      new SellerEligibilityService(
        new PostgresSellerMembershipRepository(db),
        new SellerProfileRepository(db),
        new SellerDocumentRepository(db),
      ),
  );

  app.decorate(
    'documentUploadService',
    options.documentUploadService ?? new DocumentUploadService(storageProvider),
  );

  app.decorate('healthService', new HealthService(new HealthRepository(pool)));
  app.addHook('onClose', async () => {
    await pool.end();
  });

  await app.register(fastifySwagger, {
    openapi: {
      info: { title: 'JustFishd API', version: '1.0.0' },
    },
  });

  await app.register(healthRoutes);
  await app.register(pickupPointRoutes, { prefix: '/v1' });
  await app.register(speciesRoutes, { prefix: '/v1' });
  await app.register(listingRoutes, { prefix: '/v1' });
  await app.register(orderRoutes, { prefix: '/v1' });
  await app.register(paymentRoutes, { prefix: '/v1' });
  await app.register(sellerPickupPointRoutes, { prefix: '/v1/seller' });
  await app.register(uploadRoutes, { prefix: '/v1/seller' });
  await app.register(sellerDocumentRoutes, { prefix: '/v1/seller' });
  await app.register(sellerApplicationRoutes, { prefix: '/v1/seller' });
  await app.register(sellerEligibilityRoutes, { prefix: '/v1/seller' });
  await app.register(sellerListingRoutes, { prefix: '/v1/seller' });
  await app.register(sellerProfileRoutes, { prefix: '/v1/seller' });
  await app.register(adminSellerRoutes, { prefix: '/v1/admin' });
  await app.register(adminPickupPointRoutes, { prefix: '/v1/admin' });
  await app.register(adminSpeciesRoutes, { prefix: '/v1/admin' });

  return app;
}
