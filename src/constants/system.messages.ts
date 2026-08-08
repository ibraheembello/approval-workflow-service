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

/* Health */
export const HEALTH_OK = 'Service is healthy.';
export const HEALTH_DATABASE_UNAVAILABLE =
  'Service is running but cannot reach the database.';
