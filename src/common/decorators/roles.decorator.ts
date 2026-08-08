import { SetMetadata } from '@nestjs/common';
import { UserRole } from '../../modules/users/enums/user-role.enum';

export const ROLES_KEY = 'roles';

/**
 * Restricts a route to the listed roles.
 *
 * This is a coarse first filter: it answers "is this the kind of user who ever
 * does this", not "may this user do it to this particular request". The second
 * question depends on department and ownership and is answered by the decision
 * policy inside the service, where the request itself is available.
 */
export const Roles = (...roles: UserRole[]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);
