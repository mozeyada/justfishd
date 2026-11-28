import type { FastifyInstance } from 'fastify';

import { AppError } from '@justfishd/contracts';
import type { Role } from '@justfishd/domain';

declare module 'fastify' {
  interface FastifyRequest {
    // Set by this plugin's hook; only meaningful inside role-gated scopes.
    role: Role;
  }
}

const ROLE_RANK: Record<Role, number> = { buyer: 0, seller: 1, founder: 2 };

// Route-group gate: call requireRole(app, 'seller') at the top of a route
// plugin before registering its routes (e.g. inside a { prefix: '/v1/seller' }
// group). Roles are cumulative — a founder passes a seller gate. Buyer-only
// data is protected by ownership checks, not role gates (any signed-in user
// may buy). The auth hook runs first and guarantees request.session.
// Founder gates are self-auditing (D-08: allow-list + audit replaces MFA):
// every access attempt — granted or denied — is appended through the
// AuditWriterPort before the decision. An audit-write failure fails the
// request (fail-closed; no unaudited founder access).
export function requireRole(app: FastifyInstance, minimum: Role): void {
  const requiredRank = ROLE_RANK[minimum];
  app.addHook('onRequest', async (request) => {
    const role = await app.roleResolver.resolve(request.session);
    request.role = role;
    if (minimum === 'founder') {
      await app.auditWriter.write({
        actorId: request.session.userId,
        actorEmail: request.session.email,
        role,
        action: role === 'founder' ? 'founder_access_granted' : 'founder_access_denied',
        target: request.routeOptions.url ?? request.url,
        entityType: null,
        entityId: null,
        before: null,
        after: null,
        requestId: request.id,
        ip: request.ip,
        at: new Date(),
      });
    }
    if (ROLE_RANK[role] < requiredRank) {
      throw new AppError('FORBIDDEN', `Requires ${minimum} role`);
    }
  });
}
