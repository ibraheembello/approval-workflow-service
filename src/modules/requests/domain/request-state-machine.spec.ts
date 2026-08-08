/// <reference types="jest" />
import { ActivityType } from '../enums/activity-type.enum';
import { DecisionOutcome } from '../enums/decision-outcome.enum';
import { RequestStatus } from '../enums/request-status.enum';
import {
  DECISION_ACTIVITY_TYPE,
  DECISION_TARGET_STATUS,
  REQUEST_STATUS_TRANSITIONS,
  allowedTransitionsFrom,
  canTransition,
  isDecisionFinal,
  isTerminal,
} from './request-state-machine';

const ALL_STATUSES: RequestStatus[] = Object.values(RequestStatus);
const ALL_OUTCOMES: DecisionOutcome[] = Object.values(DecisionOutcome);

/**
 * Every legal move, written out independently of the implementation.
 * A change to the transition table has to be made deliberately in two places,
 * so it cannot happen by accident.
 */
const LEGAL_MOVES: ReadonlyArray<[RequestStatus, RequestStatus]> = [
  [RequestStatus.SUBMITTED, RequestStatus.APPROVED],
  [RequestStatus.SUBMITTED, RequestStatus.REJECTED],
  [RequestStatus.SUBMITTED, RequestStatus.RETURNED],
  [RequestStatus.RETURNED, RequestStatus.SUBMITTED],
];

function isLegal(from: RequestStatus, to: RequestStatus): boolean {
  return LEGAL_MOVES.some(([f, t]) => f === from && t === to);
}

describe('request state machine', () => {
  describe('canTransition', () => {
    // Exhaustive: all 16 ordered pairs, so nothing is left unspecified.
    it.each(
      ALL_STATUSES.flatMap((from) =>
        ALL_STATUSES.map((to): [RequestStatus, RequestStatus] => [from, to]),
      ),
    )('%s to %s', (from, to) => {
      expect(canTransition(from, to)).toBe(isLegal(from, to));
    });

    it('never allows a status to move to itself', () => {
      for (const status of ALL_STATUSES) {
        expect(canTransition(status, status)).toBe(false);
      }
    });

    it('refuses a decision on an already approved request', () => {
      expect(
        canTransition(RequestStatus.APPROVED, RequestStatus.REJECTED),
      ).toBe(false);
      expect(
        canTransition(RequestStatus.APPROVED, RequestStatus.APPROVED),
      ).toBe(false);
    });

    it('refuses to reopen a rejected request', () => {
      expect(
        canTransition(RequestStatus.REJECTED, RequestStatus.SUBMITTED),
      ).toBe(false);
      expect(
        canTransition(RequestStatus.REJECTED, RequestStatus.RETURNED),
      ).toBe(false);
    });

    it('lets a returned request be resubmitted', () => {
      expect(
        canTransition(RequestStatus.RETURNED, RequestStatus.SUBMITTED),
      ).toBe(true);
    });

    it('refuses to decide a returned request without resubmission first', () => {
      expect(
        canTransition(RequestStatus.RETURNED, RequestStatus.APPROVED),
      ).toBe(false);
      expect(
        canTransition(RequestStatus.RETURNED, RequestStatus.REJECTED),
      ).toBe(false);
    });

    // A row written by an older build, or corrupted, must not crash the caller.
    it('treats an unknown current status as having no moves', () => {
      const unknown = 'ARCHIVED' as RequestStatus;
      for (const to of ALL_STATUSES) {
        expect(canTransition(unknown, to)).toBe(false);
      }
    });

    it('treats an unknown target status as not allowed', () => {
      expect(
        canTransition(RequestStatus.SUBMITTED, 'ARCHIVED' as RequestStatus),
      ).toBe(false);
    });
  });

  describe('isTerminal', () => {
    it.each([
      [RequestStatus.APPROVED, true],
      [RequestStatus.REJECTED, true],
      [RequestStatus.SUBMITTED, false],
      [RequestStatus.RETURNED, false],
    ])('%s is terminal: %s', (status, expected) => {
      expect(isTerminal(status)).toBe(expected);
    });

    it('treats an unknown status as terminal so it cannot be moved', () => {
      expect(isTerminal('ARCHIVED' as RequestStatus)).toBe(true);
    });

    it('agrees with the transition table for every status', () => {
      for (const status of ALL_STATUSES) {
        expect(isTerminal(status)).toBe(
          REQUEST_STATUS_TRANSITIONS[status].length === 0,
        );
      }
    });
  });

  describe('allowedTransitionsFrom', () => {
    it('lists all three outcomes for a submitted request', () => {
      expect(
        [...allowedTransitionsFrom(RequestStatus.SUBMITTED)].sort(),
      ).toEqual(
        [
          RequestStatus.APPROVED,
          RequestStatus.REJECTED,
          RequestStatus.RETURNED,
        ].sort(),
      );
    });

    it('returns an empty list for terminal statuses', () => {
      expect(allowedTransitionsFrom(RequestStatus.APPROVED)).toHaveLength(0);
      expect(allowedTransitionsFrom(RequestStatus.REJECTED)).toHaveLength(0);
    });

    it('returns an empty list for an unknown status', () => {
      expect(allowedTransitionsFrom('ARCHIVED' as RequestStatus)).toHaveLength(
        0,
      );
    });

    it('only ever lists moves canTransition agrees with', () => {
      for (const from of ALL_STATUSES) {
        for (const to of allowedTransitionsFrom(from)) {
          expect(canTransition(from, to)).toBe(true);
        }
      }
    });
  });

  describe('decision mapping', () => {
    it.each([
      [DecisionOutcome.APPROVE, RequestStatus.APPROVED],
      [DecisionOutcome.REJECT, RequestStatus.REJECTED],
      [DecisionOutcome.RETURN, RequestStatus.RETURNED],
    ])('%s targets %s', (outcome, status) => {
      expect(DECISION_TARGET_STATUS[outcome]).toBe(status);
    });

    it.each([
      [DecisionOutcome.APPROVE, ActivityType.APPROVED],
      [DecisionOutcome.REJECT, ActivityType.REJECTED],
      [DecisionOutcome.RETURN, ActivityType.RETURNED],
    ])('%s records %s', (outcome, activity) => {
      expect(DECISION_ACTIVITY_TYPE[outcome]).toBe(activity);
    });

    it('maps every outcome to a status reachable from SUBMITTED', () => {
      for (const outcome of ALL_OUTCOMES) {
        expect(
          canTransition(
            RequestStatus.SUBMITTED,
            DECISION_TARGET_STATUS[outcome],
          ),
        ).toBe(true);
      }
    });

    it('covers every outcome in both maps', () => {
      for (const outcome of ALL_OUTCOMES) {
        expect(DECISION_TARGET_STATUS[outcome]).toBeDefined();
        expect(DECISION_ACTIVITY_TYPE[outcome]).toBeDefined();
      }
    });

    it.each([
      [DecisionOutcome.APPROVE, true],
      [DecisionOutcome.REJECT, true],
      [DecisionOutcome.RETURN, false],
    ])('%s is final: %s', (outcome, expected) => {
      expect(isDecisionFinal(outcome)).toBe(expected);
    });
  });

  describe('transition table integrity', () => {
    it('defines an entry for every status', () => {
      for (const status of ALL_STATUSES) {
        expect(REQUEST_STATUS_TRANSITIONS[status]).toBeDefined();
      }
    });

    it('cannot be modified at runtime', () => {
      expect(Object.isFrozen(REQUEST_STATUS_TRANSITIONS)).toBe(true);
      expect(
        Object.isFrozen(REQUEST_STATUS_TRANSITIONS[RequestStatus.SUBMITTED]),
      ).toBe(true);
    });

    it('has exactly one path back into review, and it is resubmission', () => {
      const backIntoReview = ALL_STATUSES.filter((from) =>
        canTransition(from, RequestStatus.SUBMITTED),
      );
      expect(backIntoReview).toEqual([RequestStatus.RETURNED]);
    });
  });
});
