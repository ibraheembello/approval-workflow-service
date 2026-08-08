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

  /**
   * No request with that id that this caller is entitled to see.
   *
   * Returned both when the request does not exist and when it exists in
   * another department. Telling those apart would let anyone confirm which
   * request ids are real by walking them.
   */
  REQUEST_NOT_FOUND = 'REQUEST_NOT_FOUND',

  /** The request is not in a state this action can be applied to. */
  REQUEST_INVALID_TRANSITION = 'REQUEST_INVALID_TRANSITION',

  /** The caller's role does not decide requests. */
  REQUEST_DECISION_NOT_PERMITTED = 'REQUEST_DECISION_NOT_PERMITTED',

  /** A reviewer tried to decide another department's request. */
  REQUEST_DIFFERENT_DEPARTMENT = 'REQUEST_DIFFERENT_DEPARTMENT',

  /** Someone tried to decide the request they raised. */
  REQUEST_SELF_DECISION = 'REQUEST_SELF_DECISION',

  /** Someone other than the original requester tried to resubmit. */
  REQUEST_NOT_OWNER = 'REQUEST_NOT_OWNER',

  /** The Idempotency-Key header is present but malformed. */
  IDEMPOTENCY_KEY_INVALID = 'IDEMPOTENCY_KEY_INVALID',

  /** The key was already used for a different request. */
  IDEMPOTENCY_KEY_REUSED = 'IDEMPOTENCY_KEY_REUSED',

  /** The original request using this key has not finished yet. */
  IDEMPOTENCY_REQUEST_IN_PROGRESS = 'IDEMPOTENCY_REQUEST_IN_PROGRESS',

  /** The service is up but a dependency it needs is not. */
  HEALTH_DATABASE_UNAVAILABLE = 'HEALTH_DATABASE_UNAVAILABLE',

  /** Anything unhandled. The response carries no detail; the log does. */
  INTERNAL_ERROR = 'INTERNAL_ERROR',
}
