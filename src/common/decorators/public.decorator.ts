import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marks a route as reachable without authentication.
 *
 * Authentication is applied globally, so every route requires a token unless
 * it says otherwise here. Being open is the exception a developer has to write
 * down, which means forgetting to protect a new endpoint leaves it closed
 * rather than exposed.
 */
export const Public = (): MethodDecorator & ClassDecorator =>
  SetMetadata(IS_PUBLIC_KEY, true);
