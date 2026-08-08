/// <reference types="jest" />
import { Department } from '../../../common/enums/department.enum';
import { UserRole } from '../../users/enums/user-role.enum';
import {
  PolicyActor,
  PolicyDenialReason,
  PolicyResult,
  PolicySubject,
  canCommentOnRequest,
  canDecideRequest,
  canResubmitRequest,
  canViewRequest,
} from './decision-policy';

const REQUESTER_ID = 'user-requester';
const OTHER_USER_ID = 'user-other';

function actor(
  role: UserRole,
  department: Department = Department.FINANCE,
  id: string = OTHER_USER_ID,
): PolicyActor {
  return { id, role, department };
}

function request(
  department: Department = Department.FINANCE,
  requesterId: string = REQUESTER_ID,
): PolicySubject {
  return { requester_id: requesterId, department };
}

function expectAllowed(result: PolicyResult): void {
  expect(result.allowed).toBe(true);
}

function expectDenied(result: PolicyResult, reason: PolicyDenialReason): void {
  expect(result.allowed).toBe(false);
  if (!result.allowed) {
    expect(result.reason).toBe(reason);
  }
}

describe('decision policy', () => {
  describe('canViewRequest', () => {
    it('lets an admin see a request in any department', () => {
      expectAllowed(
        canViewRequest(
          actor(UserRole.ADMIN, Department.LEGAL),
          request(Department.FINANCE),
        ),
      );
    });

    it('lets a requester see their own request', () => {
      expectAllowed(
        canViewRequest(
          actor(UserRole.REQUESTER, Department.FINANCE, REQUESTER_ID),
          request(Department.FINANCE),
        ),
      );
    });

    it('lets a requester see their own request raised for another department', () => {
      expectAllowed(
        canViewRequest(
          actor(UserRole.REQUESTER, Department.FINANCE, REQUESTER_ID),
          request(Department.LEGAL),
        ),
      );
    });

    it('hides another requester’s request from a requester', () => {
      expectDenied(
        canViewRequest(
          actor(UserRole.REQUESTER, Department.FINANCE),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.NOT_VISIBLE,
      );
    });

    it('lets a reviewer see a request in their own department', () => {
      expectAllowed(
        canViewRequest(
          actor(UserRole.REVIEWER, Department.FINANCE),
          request(Department.FINANCE),
        ),
      );
    });

    it('hides another department’s request from a reviewer', () => {
      expectDenied(
        canViewRequest(
          actor(UserRole.REVIEWER, Department.LEGAL),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.NOT_VISIBLE,
      );
    });

    it('still shows a reviewer their own request raised elsewhere', () => {
      expectAllowed(
        canViewRequest(
          actor(UserRole.REVIEWER, Department.LEGAL, REQUESTER_ID),
          request(Department.FINANCE),
        ),
      );
    });
  });

  describe('canDecideRequest', () => {
    it('lets a reviewer decide a request in their own department', () => {
      expectAllowed(
        canDecideRequest(
          actor(UserRole.REVIEWER, Department.FINANCE),
          request(Department.FINANCE),
        ),
      );
    });

    it('lets an admin decide a request in any department', () => {
      expectAllowed(
        canDecideRequest(
          actor(UserRole.ADMIN, Department.LEGAL),
          request(Department.FINANCE),
        ),
      );
    });

    it('refuses a requester, whatever the department', () => {
      expectDenied(
        canDecideRequest(
          actor(UserRole.REQUESTER, Department.FINANCE),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.NOT_A_REVIEWER,
      );
    });

    it('refuses a reviewer acting outside their department', () => {
      expectDenied(
        canDecideRequest(
          actor(UserRole.REVIEWER, Department.LEGAL),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.DIFFERENT_DEPARTMENT,
      );
    });

    it('refuses a reviewer deciding their own request', () => {
      expectDenied(
        canDecideRequest(
          actor(UserRole.REVIEWER, Department.FINANCE, REQUESTER_ID),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.SELF_DECISION,
      );
    });

    // The rule that stops an approvals system being theatre.
    it('refuses an admin deciding their own request', () => {
      expectDenied(
        canDecideRequest(
          actor(UserRole.ADMIN, Department.FINANCE, REQUESTER_ID),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.SELF_DECISION,
      );
    });

    it('reports self decision ahead of a department mismatch', () => {
      expectDenied(
        canDecideRequest(
          actor(UserRole.REVIEWER, Department.LEGAL, REQUESTER_ID),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.SELF_DECISION,
      );
    });

    it('reports not a reviewer ahead of self decision', () => {
      expectDenied(
        canDecideRequest(
          actor(UserRole.REQUESTER, Department.FINANCE, REQUESTER_ID),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.NOT_A_REVIEWER,
      );
    });

    // Every role against every department pairing, so no combination is
    // left to assumption.
    it.each(
      Object.values(UserRole).flatMap((role) =>
        Object.values(Department).map((department): [UserRole, Department] => [
          role,
          department,
        ]),
      ),
    )('%s from %s deciding a FINANCE request', (role, department) => {
      const result = canDecideRequest(
        actor(role, department),
        request(Department.FINANCE),
      );

      const shouldAllow =
        role === UserRole.ADMIN ||
        (role === UserRole.REVIEWER && department === Department.FINANCE);

      expect(result.allowed).toBe(shouldAllow);
    });
  });

  describe('canCommentOnRequest', () => {
    it('allows anyone who can see the request', () => {
      expectAllowed(
        canCommentOnRequest(
          actor(UserRole.REVIEWER, Department.FINANCE),
          request(Department.FINANCE),
        ),
      );
      expectAllowed(
        canCommentOnRequest(
          actor(UserRole.REQUESTER, Department.FINANCE, REQUESTER_ID),
          request(Department.FINANCE),
        ),
      );
    });

    it('refuses anyone who cannot see the request', () => {
      expectDenied(
        canCommentOnRequest(
          actor(UserRole.REVIEWER, Department.LEGAL),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.NOT_VISIBLE,
      );
    });

    it('matches visibility exactly, for every role and department', () => {
      for (const role of Object.values(UserRole)) {
        for (const department of Object.values(Department)) {
          for (const id of [REQUESTER_ID, OTHER_USER_ID]) {
            const a = actor(role, department, id);
            const r = request(Department.FINANCE);
            expect(canCommentOnRequest(a, r)).toEqual(canViewRequest(a, r));
          }
        }
      }
    });
  });

  describe('canResubmitRequest', () => {
    it('allows the original requester', () => {
      expectAllowed(
        canResubmitRequest(
          actor(UserRole.REQUESTER, Department.FINANCE, REQUESTER_ID),
          request(Department.FINANCE),
        ),
      );
    });

    it('refuses a different requester', () => {
      expectDenied(
        canResubmitRequest(
          actor(UserRole.REQUESTER, Department.FINANCE),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.NOT_REQUEST_OWNER,
      );
    });

    it('refuses a reviewer in the same department', () => {
      expectDenied(
        canResubmitRequest(
          actor(UserRole.REVIEWER, Department.FINANCE),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.NOT_REQUEST_OWNER,
      );
    });

    // Correction means the requester answering the objection. Nobody speaks
    // for them in a record meant to be attributable, not even an admin.
    it('refuses an admin', () => {
      expectDenied(
        canResubmitRequest(
          actor(UserRole.ADMIN, Department.FINANCE),
          request(Department.FINANCE),
        ),
        PolicyDenialReason.NOT_REQUEST_OWNER,
      );
    });

    it('depends only on ownership, never on role or department', () => {
      for (const role of Object.values(UserRole)) {
        for (const department of Object.values(Department)) {
          expect(
            canResubmitRequest(
              actor(role, department, REQUESTER_ID),
              request(Department.FINANCE),
            ).allowed,
          ).toBe(true);
        }
      }
    });
  });
});
