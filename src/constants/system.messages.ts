/**
 * Every user facing string the API can return lives here.
 *
 * Keeping them in one file means wording stays consistent between services,
 * controllers, guards and the Swagger documentation, and it makes a reviewer
 * able to read the entire vocabulary of the API in one sitting.
 */

/* Generic */
export const OPERATION_SUCCESSFUL = 'Operation completed successfully.';
export const VALIDATION_FAILED = 'One or more fields failed validation.';
export const ROUTE_NOT_FOUND = 'The requested endpoint does not exist.';
export const RATE_LIMIT_EXCEEDED =
  'Too many requests. Please slow down and try again shortly.';
export const INTERNAL_ERROR =
  'Something went wrong on our side. Quote the requestId when reporting this.';
export const UNAUTHENTICATED =
  'Authentication is required to access this resource.';
export const FORBIDDEN = 'You are not permitted to perform this action.';

/* Authentication */
export const AUTH_LOGIN_SUCCESSFUL = 'Signed in successfully.';
export const AUTH_TOKEN_MISSING =
  'A bearer token is required. Send it as: Authorization: Bearer <token>.';
export const AUTH_TOKEN_INVALID =
  'Your session is not valid. Sign in again to continue.';
// Identical wording whether the address is unknown or the password is wrong.
// Distinguishing them would turn this endpoint into a way to discover which
// addresses have accounts.
export const AUTH_INVALID_CREDENTIALS = 'Email or password is incorrect.';
export const AUTH_ACCOUNT_INACTIVE =
  'This account has been deactivated. Contact an administrator.';
export const AUTH_INSUFFICIENT_ROLE = 'Your role does not permit this action.';
export const AUTH_LOGIN_THROTTLE =
  'Too many sign in attempts. Wait a moment and try again.';

/* Requests */
export const REQUEST_SUBMITTED = 'Request submitted.';
export const REQUEST_RETRIEVED = 'Request retrieved.';
export const REQUEST_LIST_RETRIEVED = 'Requests retrieved.';
export const REQUEST_DECISION_RECORDED = 'Decision recorded.';
export const REQUEST_RESUBMITTED = 'Request resubmitted for review.';
export const REQUEST_COMMENT_ADDED = 'Comment added.';

// Identical whether the request does not exist or belongs to another
// department. Telling those apart would let anyone confirm which ids are real.
export const REQUEST_NOT_FOUND = 'No request was found with that id.';
export const REQUEST_DECISION_NOT_PERMITTED =
  'Only reviewers and administrators can decide requests.';
export const REQUEST_DIFFERENT_DEPARTMENT =
  'You can only decide requests raised for your own department.';
export const REQUEST_SELF_DECISION =
  'You cannot decide a request you raised yourself.';
export const REQUEST_NOT_OWNER =
  'Only the person who raised a request can resubmit it.';
export const REQUEST_WRITE_THROTTLE =
  'Too many changes to requests. Wait a moment and try again.';

/* Idempotency */
export const IDEMPOTENCY_KEY_INVALID =
  'Idempotency-Key must be 8 to 200 characters using letters, digits, and the characters _ . : and -.';
export const IDEMPOTENCY_KEY_REUSED =
  'This Idempotency-Key was already used for a different request. Use a new key for a new operation.';
export const IDEMPOTENCY_REQUEST_IN_PROGRESS =
  'An earlier request with this Idempotency-Key is still being processed. Retry shortly.';

/* Health */
export const HEALTH_OK = 'Service is healthy.';
export const HEALTH_DATABASE_UNAVAILABLE =
  'Service is running but cannot reach the database.';
