/// <reference types="jest" />
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Department } from '../enums/department.enum';
import { ErrorCode } from '../enums/error-code.enum';
import {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../../modules/auth/interfaces/authenticated-user.interface';
import { UserRole } from '../../modules/users/enums/user-role.enum';
import { RolesGuard } from './roles.guard';

function buildUser(role: UserRole): AuthenticatedUser {
  return {
    id: 'user-1',
    email: 'user@example.com',
    full_name: 'A User',
    role,
    department: Department.FINANCE,
  };
}

function buildContext(user?: AuthenticatedUser): ExecutionContext {
  const request = { user } as AuthenticatedRequest;

  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => undefined,
    getClass: () => undefined,
  } as unknown as ExecutionContext;
}

function codeOf(error: unknown): string {
  const response = (error as { getResponse: () => unknown }).getResponse();
  return (response as { code: string }).code;
}

function rejectionCode(run: () => boolean): string {
  try {
    run();
  } catch (error) {
    return codeOf(error);
  }

  throw new Error('expected the guard to refuse, but it allowed the request');
}

describe('RolesGuard', () => {
  let reflector: { getAllAndOverride: jest.Mock };
  let guard: RolesGuard;

  beforeEach(() => {
    reflector = { getAllAndOverride: jest.fn() };
    guard = new RolesGuard(reflector as unknown as Reflector);
  });

  // No declaration means any authenticated user. It does not mean open: the
  // authentication guard has already run by this point.
  it.each([
    ['no roles declared', undefined],
    ['an empty role list', []],
  ])('allows any authenticated user when there is %s', (_label, declared) => {
    reflector.getAllAndOverride.mockReturnValue(declared);

    for (const role of Object.values(UserRole)) {
      expect(guard.canActivate(buildContext(buildUser(role)))).toBe(true);
    }
  });

  it('allows a caller holding a declared role', () => {
    reflector.getAllAndOverride.mockReturnValue([
      UserRole.REVIEWER,
      UserRole.ADMIN,
    ]);

    expect(guard.canActivate(buildContext(buildUser(UserRole.REVIEWER)))).toBe(
      true,
    );
    expect(guard.canActivate(buildContext(buildUser(UserRole.ADMIN)))).toBe(
      true,
    );
  });

  it('refuses a caller whose role is not declared', () => {
    reflector.getAllAndOverride.mockReturnValue([
      UserRole.REVIEWER,
      UserRole.ADMIN,
    ]);

    expect(
      rejectionCode(() =>
        guard.canActivate(buildContext(buildUser(UserRole.REQUESTER))),
      ),
    ).toBe(ErrorCode.AUTH_INSUFFICIENT_ROLE);
  });

  // Only reachable if a route is marked both public and role restricted,
  // which is a contradiction. Refusing is the safe reading.
  it('refuses when no user was attached', () => {
    reflector.getAllAndOverride.mockReturnValue([UserRole.ADMIN]);

    expect(rejectionCode(() => guard.canActivate(buildContext()))).toBe(
      ErrorCode.AUTH_TOKEN_MISSING,
    );
  });

  it('decides on role alone, for every role against every declaration', () => {
    for (const declared of Object.values(UserRole)) {
      reflector.getAllAndOverride.mockReturnValue([declared]);

      for (const held of Object.values(UserRole)) {
        const context = buildContext(buildUser(held));

        if (held === declared) {
          expect(guard.canActivate(context)).toBe(true);
        } else {
          expect(rejectionCode(() => guard.canActivate(context))).toBe(
            ErrorCode.AUTH_INSUFFICIENT_ROLE,
          );
        }
      }
    }
  });
});
