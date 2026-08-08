import { Request } from 'express';
import { Department } from '../../../common/enums/department.enum';
import { UserRole } from '../../users/enums/user-role.enum';

/**
 * The caller, as every guard, controller and policy sees them.
 *
 * Built from the database row on each request, never from token claims, and
 * carrying no password hash so it can be logged or passed around freely.
 */
export interface AuthenticatedUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  department: Department;
}

/**
 * An Express request after the authentication guard has run.
 *
 * `user` is optional because the same type describes a request on a public
 * route, where nothing was attached. Anything that requires a user has to say
 * so rather than assume it.
 */
export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}
