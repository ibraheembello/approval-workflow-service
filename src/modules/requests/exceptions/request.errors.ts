import {
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ErrorCode } from '../../../common/enums/error-code.enum';
import * as SYS_MSG from '../../../constants/system.messages';
import { PolicyDenialReason } from '../domain/decision-policy';
import { RequestStatus } from '../enums/request-status.enum';
import { allowedTransitionsFrom } from '../domain/request-state-machine';

/**
 * Errors the request workflow can return.
 *
 * Written as factory functions so a call site reads as `throw
 * requestNotFound()`, and so every code and message for this area sits in one
 * short file that can be reviewed against the error catalogue in the README.
 */

/**
 * 404 for both a request that does not exist and one the caller is not
 * entitled to see.
 *
 * Deliberately the same answer. A 403 on an invisible request would confirm
 * that the id is real, which is enough to map out another department's
 * requests by trying ids.
 */
export const requestNotFound = (): NotFoundException =>
  new NotFoundException({
    code: ErrorCode.REQUEST_NOT_FOUND,
    message: SYS_MSG.REQUEST_NOT_FOUND,
  });

/**
 * 422 when the request is not in a state the action applies to.
 *
 * The message names the current state and what is possible from it, because
 * the usual cause is a client acting on a stale view and the useful reply is
 * what it can do now.
 *
 * 422 rather than 409: the request was understood and well formed, but the
 * rule it asks to break is a property of the request's state.
 */
export const requestInvalidTransition = (
  from: RequestStatus,
  to: RequestStatus,
): UnprocessableEntityException => {
  const allowed = allowedTransitionsFrom(from);
  const options =
    allowed.length === 0
      ? 'It has reached a final state and cannot change again.'
      : `From ${from} it can only move to: ${allowed.join(', ')}.`;

  return new UnprocessableEntityException({
    code: ErrorCode.REQUEST_INVALID_TRANSITION,
    message: `This request is ${from} and cannot move to ${to}. ${options}`,
  });
};

/** 403 when the caller's role does not decide requests at all. */
export const requestDecisionNotPermitted = (): ForbiddenException =>
  new ForbiddenException({
    code: ErrorCode.REQUEST_DECISION_NOT_PERMITTED,
    message: SYS_MSG.REQUEST_DECISION_NOT_PERMITTED,
  });

/** 403 when a reviewer acts outside their own department. */
export const requestDifferentDepartment = (): ForbiddenException =>
  new ForbiddenException({
    code: ErrorCode.REQUEST_DIFFERENT_DEPARTMENT,
    message: SYS_MSG.REQUEST_DIFFERENT_DEPARTMENT,
  });

/** 403 when someone tries to decide their own request. */
export const requestSelfDecision = (): ForbiddenException =>
  new ForbiddenException({
    code: ErrorCode.REQUEST_SELF_DECISION,
    message: SYS_MSG.REQUEST_SELF_DECISION,
  });

/** 403 when someone other than the requester tries to resubmit. */
export const requestNotOwner = (): ForbiddenException =>
  new ForbiddenException({
    code: ErrorCode.REQUEST_NOT_OWNER,
    message: SYS_MSG.REQUEST_NOT_OWNER,
  });

/**
 * Turns a policy refusal into the right HTTP error.
 *
 * Visibility failures become 404 so the response cannot be used to confirm
 * that a request exists. Every other refusal becomes 403, because by then the
 * caller has already been shown that the request is there.
 */
export function policyDenial(
  reason: PolicyDenialReason,
): NotFoundException | ForbiddenException {
  switch (reason) {
    case PolicyDenialReason.NOT_VISIBLE:
      return requestNotFound();
    case PolicyDenialReason.NOT_A_REVIEWER:
      return requestDecisionNotPermitted();
    case PolicyDenialReason.DIFFERENT_DEPARTMENT:
      return requestDifferentDepartment();
    case PolicyDenialReason.SELF_DECISION:
      return requestSelfDecision();
    case PolicyDenialReason.NOT_REQUEST_OWNER:
      return requestNotOwner();
  }
}
