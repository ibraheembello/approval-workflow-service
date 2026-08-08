/// <reference types="jest" />
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Department } from '../../common/enums/department.enum';
import { ErrorCode } from '../enums/error-code.enum';
import { AuthenticatedRequest } from '../../modules/auth/interfaces/authenticated-user.interface';
import { UserModelAction } from '../../modules/users/actions/user.action';
import { User } from '../../modules/users/entities/user.entity';
import { UserRole } from '../../modules/users/enums/user-role.enum';
import { JwtAuthGuard, extractBearerToken } from './jwt-auth.guard';

const USER_ID = 'user-1';

function buildUser(overrides: Partial<User> = {}): User {
  return {
    id: USER_ID,
    email: 'amina.reviewer@example.com',
    full_name: 'Amina Yusuf',
    password_hash: 'scrypt$16384$8$1$c2FsdA==$a2V5',
    role: UserRole.REVIEWER,
    department: Department.FINANCE,
    is_active: true,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
}

function buildContext(authorization?: string): {
  context: ExecutionContext;
  request: AuthenticatedRequest;
} {
  const request = {
    headers: authorization === undefined ? {} : { authorization },
  } as AuthenticatedRequest;

  const context = {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;

  return { context, request };
}

/** Reads the machine readable code out of a thrown Nest exception. */
function codeOf(error: unknown): string {
  const response = (error as { getResponse: () => unknown }).getResponse();
  return (response as { code: string }).code;
}

/**
 * Returns the error code a call rejected with, and fails the test if the call
 * succeeded instead. Asserting inside a bare .catch would quietly pass when
 * the guard wrongly allows the request through, which is the exact bug these
 * tests exist to catch.
 */
async function rejectionCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return codeOf(error);
  }

  throw new Error(
    'expected the guard to reject the request, but it allowed it',
  );
}

describe('extractBearerToken', () => {
  it('reads a well formed header', () => {
    expect(extractBearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
  });

  it('accepts any capitalisation of the scheme', () => {
    expect(extractBearerToken('bearer abc')).toBe('abc');
    expect(extractBearerToken('BEARER abc')).toBe('abc');
  });

  it('tolerates surrounding and repeated whitespace', () => {
    expect(extractBearerToken('  Bearer   abc  ')).toBe('abc');
  });

  // Being strict here stops a header that merely looks right from being
  // accepted, which is the kind of leniency that hides client bugs.
  it.each([
    ['undefined', undefined],
    ['empty', ''],
    ['scheme only', 'Bearer'],
    ['scheme with no token', 'Bearer '],
    ['wrong scheme', 'Basic abc'],
    ['token with no scheme', 'abc.def.ghi'],
    ['extra segments', 'Bearer abc def'],
  ])('returns null for %s', (_label, header) => {
    expect(extractBearerToken(header)).toBeNull();
  });
});

describe('JwtAuthGuard', () => {
  let jwtService: { verifyAsync: jest.Mock };
  let userAction: { findById: jest.Mock };
  let reflector: { getAllAndOverride: jest.Mock };
  let guard: JwtAuthGuard;

  beforeEach(() => {
    jwtService = { verifyAsync: jest.fn() };
    userAction = { findById: jest.fn() };
    reflector = { getAllAndOverride: jest.fn().mockReturnValue(undefined) };

    guard = new JwtAuthGuard(
      jwtService as unknown as JwtService,
      reflector as unknown as Reflector,
      userAction as unknown as UserModelAction,
    );
  });

  it('lets a public route through without looking at the header', async () => {
    reflector.getAllAndOverride.mockReturnValue(true);
    const { context } = buildContext();

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(jwtService.verifyAsync).not.toHaveBeenCalled();
    expect(userAction.findById).not.toHaveBeenCalled();
  });

  it('attaches the caller resolved from the database', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: USER_ID });
    userAction.findById.mockResolvedValue(buildUser());

    const { context, request } = buildContext('Bearer valid.token');

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({
      id: USER_ID,
      email: 'amina.reviewer@example.com',
      full_name: 'Amina Yusuf',
      role: UserRole.REVIEWER,
      department: Department.FINANCE,
    });
  });

  // The hash must never reach request state, from where it could be logged.
  it('never copies the password hash onto the request', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: USER_ID });
    userAction.findById.mockResolvedValue(buildUser());

    const { context, request } = buildContext('Bearer valid.token');
    await guard.canActivate(context);

    expect(JSON.stringify(request.user)).not.toContain('scrypt');
    expect(request.user).not.toHaveProperty('password_hash');
  });

  // Role and department come from the row, never from the token, so a change
  // takes effect on the very next request.
  it('uses the current database role, not anything in the token', async () => {
    jwtService.verifyAsync.mockResolvedValue({
      sub: USER_ID,
      role: UserRole.ADMIN,
      department: Department.LEGAL,
    });
    userAction.findById.mockResolvedValue(
      buildUser({ role: UserRole.REQUESTER, department: Department.FINANCE }),
    );

    const { context, request } = buildContext('Bearer stale.token');
    await guard.canActivate(context);

    expect(request.user?.role).toBe(UserRole.REQUESTER);
    expect(request.user?.department).toBe(Department.FINANCE);
  });

  it('rejects a request with no token', async () => {
    const { context } = buildContext();

    await expect(rejectionCode(guard.canActivate(context))).resolves.toBe(
      ErrorCode.AUTH_TOKEN_MISSING,
    );
  });

  it('rejects a malformed authorization header', async () => {
    const { context } = buildContext('Basic abc');

    await expect(rejectionCode(guard.canActivate(context))).resolves.toBe(
      ErrorCode.AUTH_TOKEN_MISSING,
    );
    expect(jwtService.verifyAsync).not.toHaveBeenCalled();
  });

  it('rejects a token that fails verification', async () => {
    jwtService.verifyAsync.mockRejectedValue(new Error('jwt expired'));
    const { context } = buildContext('Bearer expired.token');

    await expect(rejectionCode(guard.canActivate(context))).resolves.toBe(
      ErrorCode.AUTH_TOKEN_INVALID,
    );
    expect(userAction.findById).not.toHaveBeenCalled();
  });

  it.each([
    ['a missing subject', {}],
    ['an empty subject', { sub: '' }],
    ['a non string subject', { sub: 12345 }],
  ])('rejects a token with %s', async (_label, payload) => {
    jwtService.verifyAsync.mockResolvedValue(payload);
    const { context } = buildContext('Bearer odd.token');

    await expect(rejectionCode(guard.canActivate(context))).resolves.toBe(
      ErrorCode.AUTH_TOKEN_INVALID,
    );
  });

  // Reported the same as a forged token, so the endpoint cannot confirm which
  // user ids were once real.
  it('rejects a valid token naming a user who no longer exists', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: 'deleted-user' });
    userAction.findById.mockResolvedValue(null);

    const { context } = buildContext('Bearer valid.token');

    await expect(rejectionCode(guard.canActivate(context))).resolves.toBe(
      ErrorCode.AUTH_TOKEN_INVALID,
    );
  });

  // The reason permissions are read per request rather than trusted from the
  // token: deactivation takes effect immediately.
  it('rejects a valid token for a deactivated account', async () => {
    jwtService.verifyAsync.mockResolvedValue({ sub: USER_ID });
    userAction.findById.mockResolvedValue(buildUser({ is_active: false }));

    const { context, request } = buildContext('Bearer valid.token');

    await expect(rejectionCode(guard.canActivate(context))).resolves.toBe(
      ErrorCode.AUTH_ACCOUNT_INACTIVE,
    );
    expect(request.user).toBeUndefined();
  });
});
