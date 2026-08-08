import { SetMetadata } from '@nestjs/common';

export const IDEMPOTENT_KEY = 'idempotent';

/**
 * Marks a route as safe to retry with an Idempotency-Key header.
 *
 * Applied only to the endpoints where repeating the work would actually cause
 * harm. A read can already be repeated freely, and adding the machinery there
 * would cost a write on every call to protect nothing.
 *
 * Supplying the header stays optional. A client that does not send one still
 * gets correct behaviour from the state machine and the row lock; it just
 * cannot tell a duplicate apart from a genuine refusal.
 */
export const Idempotent = (): MethodDecorator & ClassDecorator =>
  SetMetadata(IDEMPOTENT_KEY, true);
