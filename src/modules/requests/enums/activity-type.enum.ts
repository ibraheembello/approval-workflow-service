/**
 * What happened, as recorded in the append only activity history.
 *
 * Every change of state writes exactly one activity row, and so does every
 * comment. Reading a request's activities in order reconstructs its entire
 * life, which is what makes the history useful to an auditor.
 */
export enum ActivityType {
  /** The request was first put forward. */
  SUBMITTED = 'SUBMITTED',

  /** A note was added. Never changes the request's status. */
  COMMENTED = 'COMMENTED',

  /** A reviewer approved the request. */
  APPROVED = 'APPROVED',

  /** A reviewer rejected the request. */
  REJECTED = 'REJECTED',

  /** A reviewer sent the request back for correction. */
  RETURNED = 'RETURNED',

  /** The requester corrected a returned request and put it forward again. */
  RESUBMITTED = 'RESUBMITTED',
}
