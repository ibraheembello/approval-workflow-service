import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Response } from 'express';
import { Observable, from, of, throwError } from 'rxjs';
import { catchError, mergeMap, map } from 'rxjs/operators';
import { AuthenticatedRequest } from '../../auth/interfaces/authenticated-user.interface';
import { IdempotencyModelAction } from '../actions/idempotency.action';
import { IDEMPOTENT_KEY } from '../decorators/idempotent.decorator';
import {
  idempotencyKeyInvalid,
  idempotencyKeyReused,
  idempotencyRequestInProgress,
} from '../exceptions/idempotency.errors';
import { fingerprintRequest } from '../utils/request-fingerprint.util';

const HEADER = 'idempotency-key';

/**
 * Keys are letters, digits and a few separators, 8 to 200 characters. Long
 * enough that a UUID fits comfortably, short enough that the header cannot be
 * used to store arbitrary data, and restricted so a key is always safe to log.
 */
const VALID_KEY = /^[A-Za-z0-9_.:-]{8,200}$/;

/**
 * Makes a retried write return the original answer instead of doing the work
 * again.
 *
 * This solves a different problem from the row lock in the service, and both
 * are needed. The lock stops two decisions from both being applied. It cannot
 * help a client whose connection dropped after the work succeeded: that client
 * retries, finds the request already decided, and receives a 422 it has no way
 * to tell apart from a genuine refusal. Replaying the original response
 * removes that ambiguity.
 *
 * A double clicked button and a network retry are different failures. The
 * first sends two different keys and is caught by the state machine; the
 * second sends the same key and is caught here.
 *
 * The interceptor sits inside the global response transformer, so it stores
 * exactly what the handler returned. A replay is passed back through the same
 * transformer and comes out identical, except for the correlation id, which
 * belongs to the call being made now.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly action: IdempotencyModelAction,
  ) {}

  async intercept(
    context: ExecutionContext,
    next: CallHandler<unknown>,
  ): Promise<Observable<unknown>> {
    const enabled = this.reflector.getAllAndOverride<boolean | undefined>(
      IDEMPOTENT_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (enabled !== true) {
      return next.handle();
    }

    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const key = readKey(request);

    // Opt in. Without a key there is nothing to match a retry against, so the
    // request runs normally.
    if (key === null) {
      return next.handle();
    }

    if (!VALID_KEY.test(key)) {
      throw idempotencyKeyInvalid();
    }

    const user = request.user;

    // Only reachable if this were ever applied to a public route. Keys are
    // scoped per user, so without one there is nothing to scope to.
    if (user === undefined) {
      return next.handle();
    }

    const claim = await this.action.claim({
      key,
      userId: user.id,
      endpoint: describeEndpoint(request),
      // Path parameters are part of the identity, not just the body. Two
      // decisions on two different requests differ only by the id in the path.
      fingerprint: fingerprintRequest(request.params, request.body),
    });

    switch (claim.outcome) {
      case 'conflict':
        throw idempotencyKeyReused();

      case 'in_progress':
        throw idempotencyRequestInProgress();

      case 'replay':
        // Tells the client this is the earlier answer, not a fresh one.
        http.getResponse<Response>().setHeader('Idempotency-Replayed', 'true');
        return of(claim.responseBody);

      case 'claimed':
        return this.runAndRecord(next, claim.recordId);
    }
  }

  private runAndRecord(
    next: CallHandler<unknown>,
    recordId: string,
  ): Observable<unknown> {
    return next.handle().pipe(
      mergeMap((value) =>
        from(this.action.complete(recordId, value)).pipe(map(() => value)),
      ),
      catchError((error: unknown) =>
        // The claim is dropped so a retry after a failure is free to run. A
        // key held by an attempt that did nothing would turn a retryable
        // error into a permanent one.
        from(this.action.release(recordId)).pipe(
          mergeMap(() => throwError(() => error)),
        ),
      ),
    );
  }
}

/**
 * Names the operation a key was used for, as method and route pattern.
 *
 * Uses the route pattern rather than the concrete path, so the same key sent
 * to the same endpoint for a different request id is still recognised as a
 * different operation by the fingerprint rather than by the path.
 *
 * Express types the matched route loosely, so it is narrowed here rather than
 * trusted.
 */
function describeEndpoint(request: AuthenticatedRequest): string {
  const route = (request as { route?: { path?: unknown } }).route;
  const pattern = typeof route?.path === 'string' ? route.path : request.path;

  return `${request.method} ${pattern}`;
}

function readKey(request: AuthenticatedRequest): string | null {
  const raw = request.headers[HEADER];
  const value = Array.isArray(raw) ? raw[0] : raw;

  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length === 0 ? null : trimmed;
}
