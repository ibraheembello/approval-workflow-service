import { ActivityType } from '../enums/activity-type.enum';
import { DecisionOutcome } from '../enums/decision-outcome.enum';
import { RequestStatus } from '../enums/request-status.enum';

/**
 * The rules about which state a request may move to next.
 *
 * Plain functions over plain data, with no framework and no dependencies, so
 * every rule can be tested directly without mocks and read without tracing
 * through a service.
 */

/**
 * The complete set of legal moves. Any move not listed here is illegal, so
 * adding a state without deciding how it connects is a visible omission rather
 * than an accidental dead end.
 */
export const REQUEST_STATUS_TRANSITIONS: Readonly<
  Record<RequestStatus, readonly RequestStatus[]>
> = Object.freeze({
  // Open for review. All three decision outcomes are available.
  [RequestStatus.SUBMITTED]: Object.freeze([
    RequestStatus.APPROVED,
    RequestStatus.REJECTED,
    RequestStatus.RETURNED,
  ]),

  // Sent back for correction. Resubmitting is the only way forward, which is
  // what makes "return for correction" different from a rejection.
  [RequestStatus.RETURNED]: Object.freeze([RequestStatus.SUBMITTED]),

  // Final. A decision that could be revisited is not a decision.
  [RequestStatus.APPROVED]: Object.freeze([]),
  [RequestStatus.REJECTED]: Object.freeze([]),
});

/**
 * Whether a request may move from one state to another.
 *
 * The lookup is defensive because `from` arrives from the database, and a row
 * holding a value this build does not know about should read as "no moves
 * allowed" rather than throw.
 */
export function canTransition(from: RequestStatus, to: RequestStatus): boolean {
  const allowed: readonly RequestStatus[] | undefined =
    REQUEST_STATUS_TRANSITIONS[from];

  return allowed !== undefined && allowed.includes(to);
}

/** Whether a request has reached a state it can never leave. */
export function isTerminal(status: RequestStatus): boolean {
  const allowed: readonly RequestStatus[] | undefined =
    REQUEST_STATUS_TRANSITIONS[status];

  return allowed === undefined || allowed.length === 0;
}

/** Every state reachable from the given one. Useful in error messages. */
export function allowedTransitionsFrom(
  status: RequestStatus,
): readonly RequestStatus[] {
  return REQUEST_STATUS_TRANSITIONS[status] ?? [];
}

/** The state a request lands in when a reviewer chooses a given outcome. */
export const DECISION_TARGET_STATUS: Readonly<
  Record<DecisionOutcome, RequestStatus>
> = Object.freeze({
  [DecisionOutcome.APPROVE]: RequestStatus.APPROVED,
  [DecisionOutcome.REJECT]: RequestStatus.REJECTED,
  [DecisionOutcome.RETURN]: RequestStatus.RETURNED,
});

/** The history entry a given outcome records. */
export const DECISION_ACTIVITY_TYPE: Readonly<
  Record<DecisionOutcome, ActivityType>
> = Object.freeze({
  [DecisionOutcome.APPROVE]: ActivityType.APPROVED,
  [DecisionOutcome.REJECT]: ActivityType.REJECTED,
  [DecisionOutcome.RETURN]: ActivityType.RETURNED,
});

/** Whether landing in this state means the request is finished. */
export function isDecisionFinal(outcome: DecisionOutcome): boolean {
  return isTerminal(DECISION_TARGET_STATUS[outcome]);
}
