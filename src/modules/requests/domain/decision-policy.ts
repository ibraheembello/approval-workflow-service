import { Department } from '../../../common/enums/department.enum';
import { UserRole } from '../../users/enums/user-role.enum';

/**
 * Who may do what to a given request.
 *
 * Roles alone are not enough to answer this. Whether an actor may decide a
 * request also depends on which department it belongs to and on whether the
 * actor raised it. Keeping those three inputs in one place, as pure functions,
 * means the rules can be read in full and tested exhaustively.
 */

/** The acting user, reduced to only the fields the rules actually read. */
export interface PolicyActor {
  id: string;
  role: UserRole;
  department: Department;
}

/** The request being acted on, reduced the same way. */
export interface PolicySubject {
  requester_id: string;
  department: Department;
}

/** Why an action was refused. Surfaced as an error code, so it is stable. */
export enum PolicyDenialReason {
  /** The actor's role does not decide requests at all. */
  NOT_A_REVIEWER = 'NOT_A_REVIEWER',

  /** A reviewer tried to act outside their own department. */
  DIFFERENT_DEPARTMENT = 'DIFFERENT_DEPARTMENT',

  /** Someone tried to decide their own request. */
  SELF_DECISION = 'SELF_DECISION',

  /** Someone other than the original requester tried to resubmit. */
  NOT_REQUEST_OWNER = 'NOT_REQUEST_OWNER',

  /** The actor is not entitled to see this request at all. */
  NOT_VISIBLE = 'NOT_VISIBLE',
}

export type PolicyResult =
  { allowed: true } | { allowed: false; reason: PolicyDenialReason };

const ALLOWED: PolicyResult = Object.freeze({ allowed: true });

function denied(reason: PolicyDenialReason): PolicyResult {
  return { allowed: false, reason };
}

/**
 * Visibility.
 *
 * Admins see everything. Requesters see what they raised. Reviewers see their
 * own department. Anything else is invisible, which keeps one department's
 * requests out of another department's hands.
 */
export function canViewRequest(
  actor: PolicyActor,
  request: PolicySubject,
): PolicyResult {
  if (actor.role === UserRole.ADMIN) {
    return ALLOWED;
  }

  if (actor.id === request.requester_id) {
    return ALLOWED;
  }

  if (
    actor.role === UserRole.REVIEWER &&
    actor.department === request.department
  ) {
    return ALLOWED;
  }

  return denied(PolicyDenialReason.NOT_VISIBLE);
}

/**
 * Deciding: approve, reject, or return for correction.
 *
 * The self decision check comes before the department check on purpose. When
 * both are violated, being asked to review your own request is the more
 * fundamental problem, and it is the more useful thing to tell the caller.
 *
 * Self decision applies to admins too. An admin approving their own request is
 * still nobody reviewing it, and an approvals system that allows that is not
 * really an approvals system.
 */
export function canDecideRequest(
  actor: PolicyActor,
  request: PolicySubject,
): PolicyResult {
  if (actor.role === UserRole.REQUESTER) {
    return denied(PolicyDenialReason.NOT_A_REVIEWER);
  }

  if (actor.id === request.requester_id) {
    return denied(PolicyDenialReason.SELF_DECISION);
  }

  if (
    actor.role === UserRole.REVIEWER &&
    actor.department !== request.department
  ) {
    return denied(PolicyDenialReason.DIFFERENT_DEPARTMENT);
  }

  return ALLOWED;
}

/**
 * Commenting.
 *
 * Anyone who can see a request can comment on it, including after a decision.
 * Later notes are often the most useful part of an audit trail, and a comment
 * cannot change the request's state, so allowing them costs nothing.
 */
export function canCommentOnRequest(
  actor: PolicyActor,
  request: PolicySubject,
): PolicyResult {
  return canViewRequest(actor, request);
}

/**
 * Resubmitting a returned request.
 *
 * Only the person who raised it. Correction means the requester answering the
 * reviewer's objection, so a third party correcting it on their behalf would
 * put words in their mouth in a record meant to be attributable. Admins are
 * not exempt.
 */
export function canResubmitRequest(
  actor: PolicyActor,
  request: PolicySubject,
): PolicyResult {
  if (actor.id !== request.requester_id) {
    return denied(PolicyDenialReason.NOT_REQUEST_OWNER);
  }

  return ALLOWED;
}
