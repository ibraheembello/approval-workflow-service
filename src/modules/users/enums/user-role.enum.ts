/**
 * What a user is allowed to do, kept deliberately small.
 *
 * Roles answer "what kind of actor is this". They do not answer "may this
 * actor act on this specific request", which also depends on department and
 * ownership. That second question belongs to the decision policy.
 */
export enum UserRole {
  /** Submits requests and corrects them when they are returned. */
  REQUESTER = 'REQUESTER',

  /** Decides requests, limited to their own department. */
  REVIEWER = 'REVIEWER',

  /** Decides requests in any department. */
  ADMIN = 'ADMIN',
}
