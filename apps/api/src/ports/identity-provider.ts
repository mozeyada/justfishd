export interface SessionIdentity {
  userId: string;
  email: string;
}

export interface IdentityProviderPort {
  // Invalid tokens must be rejected with an AppError carrying code UNAUTHORIZED.
  verifySession(token: string): Promise<SessionIdentity>;
}
