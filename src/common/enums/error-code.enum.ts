/**
 * Stable, machine readable identifiers for every failure a client can receive.
 *
 * A client should branch on `code`, never on the human readable `message`.
 * Messages get reworded; codes do not. Each value is documented in the error
 * catalogue in the README.
 */
export enum ErrorCode {
  /** Request body, query or path parameters failed validation. */
  VALIDATION_FAILED = 'VALIDATION_FAILED',

  /** Credentials are missing, malformed or expired. */
  UNAUTHENTICATED = 'UNAUTHENTICATED',

  /** Caller is known but not permitted to perform this action. */
  FORBIDDEN = 'FORBIDDEN',

  /** No route matches the requested method and path. */
  ROUTE_NOT_FOUND = 'ROUTE_NOT_FOUND',

  /** Caller exceeded the configured rate limit. */
  RATE_LIMIT_EXCEEDED = 'RATE_LIMIT_EXCEEDED',

  /** No bearer token was supplied. */
  AUTH_TOKEN_MISSING = 'AUTH_TOKEN_MISSING',

  /** The token is malformed, expired, signed with the wrong key, or its
   * subject no longer exists. Deliberately one code for all of those. */
  AUTH_TOKEN_INVALID = 'AUTH_TOKEN_INVALID',

  /** Email and password did not match an account. */
  AUTH_INVALID_CREDENTIALS = 'AUTH_INVALID_CREDENTIALS',

  /** The account exists but has been deactivated. */
  AUTH_ACCOUNT_INACTIVE = 'AUTH_ACCOUNT_INACTIVE',

  /** The caller's role is not one this endpoint accepts. */
  AUTH_INSUFFICIENT_ROLE = 'AUTH_INSUFFICIENT_ROLE',

  /** The service is up but a dependency it needs is not. */
  HEALTH_DATABASE_UNAVAILABLE = 'HEALTH_DATABASE_UNAVAILABLE',

  /** Anything unhandled. The response carries no detail; the log does. */
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}
