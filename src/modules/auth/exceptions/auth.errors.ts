import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ErrorCode } from '../../../common/enums/error-code.enum';
import * as SYS_MSG from '../../../constants/system.messages';

/**
 * Authentication and authorisation errors.
 *
 * Each returns a Nest exception whose body carries a stable code alongside the
 * human message, which the global exception filter surfaces to the client.
 *
 * These are written as factory functions rather than exception subclasses so
 * a call site reads as `throw invalidCredentials()`, and so every message and
 * code for this area can be reviewed in one short file.
 */

/** 401 when the request carried no bearer token at all. */
export const authTokenMissing = (): UnauthorizedException =>
  new UnauthorizedException({
    code: ErrorCode.AUTH_TOKEN_MISSING,
    message: SYS_MSG.AUTH_TOKEN_MISSING,
  });

/**
 * 401 for every other token problem: malformed, expired, wrong signature, or
 * naming a user who no longer exists.
 *
 * One code covers all of them on purpose. Telling a caller which of those went
 * wrong helps someone probing for valid user ids far more than it helps a
 * legitimate client, whose only sensible response is to sign in again.
 */
export const authTokenInvalid = (): UnauthorizedException =>
  new UnauthorizedException({
    code: ErrorCode.AUTH_TOKEN_INVALID,
    message: SYS_MSG.AUTH_TOKEN_INVALID,
  });

/**
 * 401 when sign in fails.
 *
 * Returned identically for an unknown address and a wrong password, so the
 * endpoint cannot be used to find out which addresses have accounts.
 */
export const invalidCredentials = (): UnauthorizedException =>
  new UnauthorizedException({
    code: ErrorCode.AUTH_INVALID_CREDENTIALS,
    message: SYS_MSG.AUTH_INVALID_CREDENTIALS,
  });

/**
 * 403 when the account exists and the password is right, but the account has
 * been deactivated.
 *
 * Distinguished from bad credentials because it is only reachable by someone
 * who already proved they own the account, so it leaks nothing, and because a
 * deactivated user needs to be told to contact an administrator rather than
 * retype their password.
 */
export const accountInactive = (): ForbiddenException =>
  new ForbiddenException({
    code: ErrorCode.AUTH_ACCOUNT_INACTIVE,
    message: SYS_MSG.AUTH_ACCOUNT_INACTIVE,
  });

/** 403 when the caller is authenticated but holds the wrong role. */
export const insufficientRole = (): ForbiddenException =>
  new ForbiddenException({
    code: ErrorCode.AUTH_INSUFFICIENT_ROLE,
    message: SYS_MSG.AUTH_INSUFFICIENT_ROLE,
  });
