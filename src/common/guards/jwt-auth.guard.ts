import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import {
  accountInactive,
  authTokenInvalid,
  authTokenMissing,
} from '../../modules/auth/exceptions/auth.errors';
import {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../../modules/auth/interfaces/authenticated-user.interface';
import { JwtPayload } from '../../modules/auth/interfaces/jwt-payload.interface';
import { UserModelAction } from '../../modules/users/actions/user.action';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Verifies the bearer token and resolves the caller.
 *
 * Registered globally, so every route is closed unless it is explicitly marked
 * public. A new endpoint that its author forgets to think about is protected,
 * not exposed.
 *
 * The token is only ever used to answer "who is this". The user's role,
 * department and active state are read from the database on every request, so
 * a deactivated account or a department change takes effect immediately rather
 * than whenever the token happens to expire.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    private readonly userAction: UserModelAction,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(
      IS_PUBLIC_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (isPublic === true) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = extractBearerToken(request.headers.authorization);

    if (token === null) {
      throw authTokenMissing();
    }

    const payload = await this.verify(token);
    const user = await this.userAction.findById(payload.sub);

    // A token naming a user who no longer exists is reported the same way as a
    // forged one. Saying "that user is gone" would confirm which ids were once
    // real.
    if (user === null) {
      throw authTokenInvalid();
    }

    if (!user.is_active) {
      throw accountInactive();
    }

    request.user = toAuthenticatedUser(user);

    return true;
  }

  private async verify(token: string): Promise<JwtPayload> {
    let payload: JwtPayload;

    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(token);
    } catch {
      // Expired, malformed and wrongly signed all land here and all mean the
      // same thing to a client: sign in again.
      throw authTokenInvalid();
    }

    if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
      throw authTokenInvalid();
    }

    return payload;
  }
}

/**
 * Pulls the token out of an Authorization header.
 *
 * Requires the exact form `Bearer <token>`. Being strict here avoids accepting
 * a header that only looks right, which is the kind of leniency that hides
 * client bugs until they matter.
 */
export function extractBearerToken(header: string | undefined): string | null {
  if (typeof header !== 'string') {
    return null;
  }

  const [scheme, token, ...rest] = header.trim().split(/\s+/);

  if (scheme?.toLowerCase() !== 'bearer') {
    return null;
  }

  if (token === undefined || token.length === 0 || rest.length > 0) {
    return null;
  }

  return token;
}

function toAuthenticatedUser(user: {
  id: string;
  email: string;
  full_name: string;
  role: AuthenticatedUser['role'];
  department: AuthenticatedUser['department'];
}): AuthenticatedUser {
  // Copied field by field rather than spread, so a column added to the entity
  // later (another secret, for instance) cannot silently ride along into
  // request state and from there into a log line.
  return {
    id: user.id,
    email: user.email,
    full_name: user.full_name,
    role: user.role,
    department: user.department,
  };
}
