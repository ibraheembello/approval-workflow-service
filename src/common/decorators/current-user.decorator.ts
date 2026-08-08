import { ExecutionContext, createParamDecorator } from '@nestjs/common';
import {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../../modules/auth/interfaces/authenticated-user.interface';

/**
 * Injects the authenticated caller into a handler.
 *
 * `@CurrentUser()` gives the whole user, `@CurrentUser('id')` a single field.
 *
 * The return type is non optional because this only ever runs after the
 * authentication guard has attached a user. Using it on a route marked public
 * is a programming error, and the throw below says so plainly instead of
 * handing the handler an undefined it would go on to dereference.
 */
export const CurrentUser = createParamDecorator(
  (
    field: keyof AuthenticatedUser | undefined,
    context: ExecutionContext,
  ): AuthenticatedUser | AuthenticatedUser[keyof AuthenticatedUser] => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;

    if (user === undefined) {
      throw new Error(
        'CurrentUser was used on a route with no authenticated user. Remove @Public or remove the decorator.',
      );
    }

    return field === undefined ? user : user[field];
  },
);
