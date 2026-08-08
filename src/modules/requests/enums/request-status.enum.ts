/**
 * The four states a request can be in.
 *
 * There is no draft state, because the brief's verb is submit: a request
 * exists only once it has been put forward for review.
 */
export enum RequestStatus {
  /** Awaiting a decision. The only state a decision can be made from. */
  SUBMITTED = 'SUBMITTED',

  /** Sent back for correction. The requester can amend it and resubmit. */
  RETURNED = 'RETURNED',

  /** Approved. Final. */
  APPROVED = 'APPROVED',

  /** Rejected. Final. */
  REJECTED = 'REJECTED',
}
