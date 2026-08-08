/// <reference types="jest" />
import { CallHandler, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { firstValueFrom, of, throwError } from 'rxjs';
import { Department } from '../../../common/enums/department.enum';
import { ErrorCode } from '../../../common/enums/error-code.enum';
import { UserRole } from '../../users/enums/user-role.enum';
import { IdempotencyModelAction } from '../actions/idempotency.action';
import { IdempotencyInterceptor } from './idempotency.interceptor';

const HANDLER_RESULT = { statusCode: 200, message: 'Decision recorded.' };

function codeOf(error: unknown): string {
  const response = (error as { getResponse: () => unknown }).getResponse();
  return (response as { code: string }).code;
}

async function rejectionCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return codeOf(error);
  }

  throw new Error('expected the request to be refused, but it was allowed');
}

describe('IdempotencyInterceptor', () => {
  let action: {
    claim: jest.Mock;
    complete: jest.Mock;
    release: jest.Mock;
  };
  let reflector: { getAllAndOverride: jest.Mock };
  let interceptor: IdempotencyInterceptor;
  let setHeader: jest.Mock;

  beforeEach(() => {
    action = {
      claim: jest.fn(),
      complete: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
    };
    reflector = { getAllAndOverride: jest.fn().mockReturnValue(true) };
    setHeader = jest.fn();

    interceptor = new IdempotencyInterceptor(
      reflector as unknown as Reflector,
      action as unknown as IdempotencyModelAction,
    );
  });

  function buildContext(
    headers: Record<string, string> = {},
    body: unknown = { outcome: 'APPROVE' },
    withUser = true,
  ): ExecutionContext {
    const request = {
      method: 'POST',
      path: '/api/v1/requests/abc/decision',
      route: { path: '/requests/:id/decision' },
      params: { id: 'abc' },
      headers,
      body,
      user: withUser
        ? {
            id: 'user-1',
            email: 'amina@example.com',
            full_name: 'Amina Yusuf',
            role: UserRole.REVIEWER,
            department: Department.FINANCE,
          }
        : undefined,
    };

    return {
      switchToHttp: () => ({
        getRequest: () => request,
        getResponse: () => ({ setHeader }),
      }),
      getHandler: () => undefined,
      getClass: () => undefined,
    } as unknown as ExecutionContext;
  }

  const handler = (value: unknown = HANDLER_RESULT): CallHandler => ({
    handle: () => of(value),
  });

  const failingHandler = (error: Error): CallHandler => ({
    handle: () => throwError(() => error),
  });

  describe('when the route is not marked idempotent', () => {
    it('does nothing at all', async () => {
      reflector.getAllAndOverride.mockReturnValue(undefined);

      const result = await firstValueFrom(
        await interceptor.intercept(
          buildContext({ 'idempotency-key': 'abcdefgh' }),
          handler(),
        ),
      );

      expect(result).toBe(HANDLER_RESULT);
      expect(action.claim).not.toHaveBeenCalled();
    });
  });

  describe('when no key is supplied', () => {
    // Opt in. Without a key there is nothing to match a retry against, and the
    // state machine still protects correctness.
    it('runs the request normally', async () => {
      const result = await firstValueFrom(
        await interceptor.intercept(buildContext(), handler()),
      );

      expect(result).toBe(HANDLER_RESULT);
      expect(action.claim).not.toHaveBeenCalled();
    });

    it('treats a blank key as no key', async () => {
      await firstValueFrom(
        await interceptor.intercept(
          buildContext({ 'idempotency-key': '   ' }),
          handler(),
        ),
      );

      expect(action.claim).not.toHaveBeenCalled();
    });
  });

  describe('key validation', () => {
    it.each([
      ['too short', 'abc'],
      ['too long', 'a'.repeat(201)],
      ['a space inside', 'abc defgh'],
      ['a slash', 'abcd/efgh'],
      ['a newline', 'abcdefgh\nx'],
      ['a quote', 'abcdefgh"x'],
    ])('refuses a key with %s', async (_label, key) => {
      await expect(
        rejectionCode(
          interceptor.intercept(
            buildContext({ 'idempotency-key': key }),
            handler(),
          ),
        ),
      ).resolves.toBe(ErrorCode.IDEMPOTENCY_KEY_INVALID);

      expect(action.claim).not.toHaveBeenCalled();
    });

    it.each([
      ['a uuid', '3f1c8d2e-4b5a-4c6d-8e9f-0a1b2c3d4e5f'],
      ['letters and digits', 'abc12345'],
      ['dots and colons', 'order:2026.08.08:001'],
      ['underscores', 'my_key_00001'],
    ])('accepts %s', async (_label, key) => {
      action.claim.mockResolvedValue({ outcome: 'claimed', recordId: 'rec-1' });

      await firstValueFrom(
        await interceptor.intercept(
          buildContext({ 'idempotency-key': key }),
          handler(),
        ),
      );

      expect(action.claim).toHaveBeenCalledTimes(1);
    });
  });

  describe('first use of a key', () => {
    it('runs the handler and stores the response', async () => {
      action.claim.mockResolvedValue({ outcome: 'claimed', recordId: 'rec-1' });

      const result = await firstValueFrom(
        await interceptor.intercept(
          buildContext({ 'idempotency-key': 'first-key-1' }),
          handler(),
        ),
      );

      expect(result).toBe(HANDLER_RESULT);
      expect(action.complete).toHaveBeenCalledWith('rec-1', HANDLER_RESULT);
      expect(action.release).not.toHaveBeenCalled();
    });

    it('claims the key against the user, route and body', async () => {
      action.claim.mockResolvedValue({ outcome: 'claimed', recordId: 'rec-1' });

      await firstValueFrom(
        await interceptor.intercept(
          buildContext({ 'idempotency-key': 'first-key-1' }),
          handler(),
        ),
      );

      expect(action.claim).toHaveBeenCalledWith(
        expect.objectContaining({
          key: 'first-key-1',
          userId: 'user-1',
          endpoint: 'POST /requests/:id/decision',
          fingerprint: expect.stringMatching(/^[a-f0-9]{64}$/) as unknown,
        }),
      );
    });
  });

  describe('retry of a finished request', () => {
    it('replays the stored response without running the handler', async () => {
      const stored = { statusCode: 200, message: 'Decision recorded.' };
      action.claim.mockResolvedValue({
        outcome: 'replay',
        responseBody: stored,
      });

      const handlerSpy = jest.fn(() => of(HANDLER_RESULT));

      const result = await firstValueFrom(
        await interceptor.intercept(
          buildContext({ 'idempotency-key': 'replay-key-1' }),
          { handle: handlerSpy },
        ),
      );

      expect(result).toBe(stored);
      expect(handlerSpy).not.toHaveBeenCalled();
      expect(action.complete).not.toHaveBeenCalled();
    });

    it('marks the response as a replay so the client can tell', async () => {
      action.claim.mockResolvedValue({ outcome: 'replay', responseBody: {} });

      await firstValueFrom(
        await interceptor.intercept(
          buildContext({ 'idempotency-key': 'replay-key-1' }),
          handler(),
        ),
      );

      expect(setHeader).toHaveBeenCalledWith('Idempotency-Replayed', 'true');
    });
  });

  describe('conflicting and concurrent use', () => {
    // A retry is by definition the same request. A key arriving with different
    // content is a client bug, and replaying would hide it behind a success.
    it('refuses a key reused for a different request', async () => {
      action.claim.mockResolvedValue({ outcome: 'conflict' });

      await expect(
        rejectionCode(
          interceptor.intercept(
            buildContext({ 'idempotency-key': 'reused-key-1' }),
            handler(),
          ),
        ),
      ).resolves.toBe(ErrorCode.IDEMPOTENCY_KEY_REUSED);
    });

    // Two identical requests at the same instant: one works, the other waits.
    it('refuses a second request while the first is still running', async () => {
      action.claim.mockResolvedValue({ outcome: 'in_progress' });

      await expect(
        rejectionCode(
          interceptor.intercept(
            buildContext({ 'idempotency-key': 'racing-key-1' }),
            handler(),
          ),
        ),
      ).resolves.toBe(ErrorCode.IDEMPOTENCY_REQUEST_IN_PROGRESS);
    });
  });

  describe('when the request fails', () => {
    /**
     * A key held by an attempt that did nothing would turn a retryable error
     * into a permanent one: the client retries, exactly as it should, and is
     * told its request was already handled when nothing happened.
     */
    it('drops the claim so a retry can run', async () => {
      action.claim.mockResolvedValue({ outcome: 'claimed', recordId: 'rec-1' });

      await expect(
        firstValueFrom(
          await interceptor.intercept(
            buildContext({ 'idempotency-key': 'failing-key-1' }),
            failingHandler(new Error('database is down')),
          ),
        ),
      ).rejects.toThrow('database is down');

      expect(action.release).toHaveBeenCalledWith('rec-1');
      expect(action.complete).not.toHaveBeenCalled();
    });

    it('rethrows the original error rather than masking it', async () => {
      action.claim.mockResolvedValue({ outcome: 'claimed', recordId: 'rec-1' });
      const original = new Error('invalid transition');

      await expect(
        firstValueFrom(
          await interceptor.intercept(
            buildContext({ 'idempotency-key': 'failing-key-2' }),
            failingHandler(original),
          ),
        ),
      ).rejects.toBe(original);
    });
  });
});
