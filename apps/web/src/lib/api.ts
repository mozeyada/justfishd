import {
  checkoutResponseSchema,
  errorEnvelopeSchema,
  orderSchema,
  publicListingDetailSchema,
  publicListingListResponseSchema,
} from '@justfishd/contracts';
import type {
  CheckoutResponse,
  CreateOrderBody,
  OrderDto,
  PublicListingDetail,
  PublicListingListResponse,
} from '@justfishd/contracts';

// Browser-only client for the JustFishd API (TECH-DESIGN §8). The API base
// URL is public by design (NEXT_PUBLIC_*); the auth token comes from Clerk.

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly requestId: string | undefined;

  constructor(code: string, message: string, status: number, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.requestId = requestId;
  }
}

// Structural stand-in for ZodType<T> (web cannot import zod directly under
// pnpm's strict dependency isolation; the contracts schemas satisfy this).
interface ResponseSchema<T> {
  safeParse(payload: unknown): { success: true; data: T } | { success: false; data?: never };
}

function parseOrThrow<T>(schema: ResponseSchema<T>, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new ApiError('INVALID_RESPONSE', 'The API returned an unexpected response', 502);
  }
  return result.data;
}

interface ApiRequest {
  path: string;
  method?: 'GET' | 'POST';
  token?: string | null;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

async function apiRequest({
  path,
  method = 'GET',
  token,
  body,
  headers,
  signal,
}: ApiRequest): Promise<Response> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token !== undefined && token !== null ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal,
  });

  if (!response.ok) {
    const payload: unknown = await response.json().catch(() => null);
    const envelope = payload === null ? undefined : errorEnvelopeSchema.safeParse(payload).data;
    if (envelope !== undefined) {
      throw new ApiError(envelope.code, envelope.message, response.status, envelope.requestId);
    }
    throw new ApiError(
      'UNKNOWN',
      `The API request failed with status ${response.status}`,
      response.status,
    );
  }
  return response;
}

export async function listPublicListings(input: {
  cursor?: string;
  limit?: number;
  signal?: AbortSignal;
}): Promise<PublicListingListResponse> {
  const query = new URLSearchParams();
  if (input.cursor !== undefined) query.set('cursor', input.cursor);
  if (input.limit !== undefined) query.set('limit', String(input.limit));
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  const response = await apiRequest({ path: `/v1/listings${suffix}`, signal: input.signal });
  return parseOrThrow(publicListingListResponseSchema, await response.json());
}

export async function getPublicListing(listingId: string): Promise<PublicListingDetail> {
  const response = await apiRequest({ path: `/v1/listings/${listingId}` });
  return parseOrThrow(publicListingDetailSchema, await response.json());
}

export async function createOrder(input: {
  body: CreateOrderBody;
  idempotencyKey: string;
  token: string;
}): Promise<OrderDto> {
  const response = await apiRequest({
    path: '/v1/orders',
    method: 'POST',
    token: input.token,
    body: input.body,
    headers: { 'idempotency-key': input.idempotencyKey },
  });
  return parseOrThrow(orderSchema, await response.json());
}

export async function getOrder(input: { orderId: string; token: string }): Promise<OrderDto> {
  const response = await apiRequest({
    path: `/v1/orders/${input.orderId}`,
    token: input.token,
  });
  return parseOrThrow(orderSchema, await response.json());
}

export async function checkoutOrder(input: {
  orderId: string;
  idempotencyKey: string;
  token: string;
}): Promise<CheckoutResponse> {
  const response = await apiRequest({
    path: `/v1/orders/${input.orderId}/checkout`,
    method: 'POST',
    token: input.token,
    headers: { 'idempotency-key': input.idempotencyKey },
  });
  return parseOrThrow(checkoutResponseSchema, await response.json());
}

export async function payOrder(input: {
  orderId: string;
  outcome: 'succeeded' | 'failed';
  token: string;
}): Promise<void> {
  await apiRequest({
    path: `/v1/orders/${input.orderId}/pay`,
    method: 'POST',
    token: input.token,
    body: { outcome: input.outcome },
  });
}

export function errorMessageOf(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  return 'Something went wrong. Please try again.';
}

export function isApiErrorCode(error: unknown, code: string): boolean {
  return error instanceof ApiError && error.code === code;
}
