import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  authTokenMissing,
  insufficientRole,
} from '../../modules/auth/exceptions/auth.errors';
import { AuthenticatedRequest } from '../../modules/auth/interfaces/authenticated-user.interface';
import { UserRole } from '../../modules/users/enums/user-role.enum';
import { ROLES_KEY } from '../decorators/roles.decorator';

/**
 * Enforces the roles a route declares with @Roles.
 *
 * This is the coarse filter only. It answers "is this the kind of user who
 * ever performs this action". Whether they may perform it on one particular
 * request depends on department and ownership, which this guard cannot know
 * because it has no access to the request being acted on. That finer question
 * belongs to the decision policy, and both checks have to pass.
 *
 * Runs after the authentication guard, so a caller is already resolved.
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<UserRole[] | undefined>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    // No declaration means the route accepts any authenticated user. It does
    // not mean the route is open: the authentication guard has already run.
    if (required === undefined || required.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;

    // Only reachable if a route is marked both public and role restricted,
    // which is a contradiction. Refusing is the safe reading of it.
    if (user === undefined) {
      throw authTokenMissing();
    }

    if (!required.includes(user.role)) {
      throw insufficientRole();
    }

    return true;
  }
}
