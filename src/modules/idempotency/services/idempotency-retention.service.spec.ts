/// <reference types="jest" />
import { ConfigService } from '@nestjs/config';
import { IdempotencyModelAction } from '../actions/idempotency.action';
import { IdempotencyRetentionService } from './idempotency-retention.service';

describe('IdempotencyRetentionService', () => {
  let action: { deleteOlderThan: jest.Mock };
  let service: IdempotencyRetentionService;

  function build(retentionHours = 24): IdempotencyRetentionService {
    const configService = {
      getOrThrow: jest.fn().mockReturnValue({ retentionHours }),
    } as unknown as ConfigService;

    return new IdempotencyRetentionService(
      action as unknown as IdempotencyModelAction,
      configService,
    );
  }

  /** The cutoff passed to the first delete, typed rather than read as any. */
  function firstCutoff(): Date {
    const calls = action.deleteOlderThan.mock.calls as Array<[Date]>;
    return calls[0][0];
  }

  beforeEach(() => {
    action = { deleteOlderThan: jest.fn().mockResolvedValue(0) };
    service = build();
  });

  it('deletes records older than the configured window', async () => {
    const before = Date.now();
    await service.sweep();
    const after = Date.now();

    expect(action.deleteOlderThan).toHaveBeenCalledTimes(1);

    const cutoff = firstCutoff();
    const twentyFourHours = 24 * 60 * 60 * 1000;

    expect(cutoff.getTime()).toBeGreaterThanOrEqual(before - twentyFourHours);
    expect(cutoff.getTime()).toBeLessThanOrEqual(after - twentyFourHours);
  });

  it('honours a different retention window', async () => {
    await build(1).sweep();

    const cutoff = firstCutoff();
    const oneHourAgo = Date.now() - 60 * 60 * 1000;

    // Within a second of an hour ago, allowing for execution time.
    expect(Math.abs(cutoff.getTime() - oneHourAgo)).toBeLessThan(1000);
  });

  /**
   * The sweep is housekeeping. A database hiccup during it must not take the
   * process down, and the only consequence of skipping one run is that some
   * rows survive an extra hour.
   */
  it('swallows a failure rather than letting it escape', async () => {
    action.deleteOlderThan.mockRejectedValue(new Error('connection refused'));

    await expect(service.sweep()).resolves.toBeUndefined();
  });

  it('still runs on the next sweep after a failure', async () => {
    action.deleteOlderThan.mockRejectedValueOnce(new Error('connection lost'));
    await service.sweep();

    action.deleteOlderThan.mockResolvedValue(7);
    await service.sweep();

    expect(action.deleteOlderThan).toHaveBeenCalledTimes(2);
  });
});
