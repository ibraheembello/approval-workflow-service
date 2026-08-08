import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { IdempotencyRecord } from '../entities/idempotency-record.entity';
import { IdempotencyStatus } from '../enums/idempotency-status.enum';

/** Postgres reports a unique constraint violation with this code. */
const UNIQUE_VIOLATION = '23505';

export interface ClaimInput {
  key: string;
  userId: string;
  endpoint: string;
  fingerprint: string;
}

export type ClaimResult =
  /** The key is ours. Do the work, then complete or release the claim. */
  | { outcome: 'claimed'; recordId: string }
  /** Seen before and finished. Return the stored response. */
  | { outcome: 'replay'; responseBody: unknown }
  /** The first request is still running. */
  | { outcome: 'in_progress' }
  /** The key was used for a different endpoint or a different body. */
  | { outcome: 'conflict' };

/**
 * All database access for idempotency keys.
 *
 * The whole mechanism rests on a unique index rather than on reading before
 * writing. A check followed by an insert has a gap between the two, and two
 * simultaneous requests both pass the check. Letting the database arbitrate
 * closes that gap, because only one insert can win.
 */
@Injectable()
export class IdempotencyModelAction {
  constructor(
    @InjectRepository(IdempotencyRecord)
    private readonly repository: Repository<IdempotencyRecord>,
  ) {}

  /**
   * Attempts to claim a key, and reports what to do about the answer.
   */
  async claim(input: ClaimInput): Promise<ClaimResult> {
    try {
      const record = await this.repository.save(
        this.repository.create({
          key: input.key,
          user_id: input.userId,
          endpoint: input.endpoint,
          request_fingerprint: input.fingerprint,
          status: IdempotencyStatus.IN_PROGRESS,
          response_body: null,
          completed_at: null,
        }),
      );

      return { outcome: 'claimed', recordId: record.id };
    } catch (error) {
      if (!isUniqueViolation(error)) {
        throw error;
      }

      return this.inspectExisting(input);
    }
  }

  private async inspectExisting(input: ClaimInput): Promise<ClaimResult> {
    const existing = await this.repository.findOne({
      where: { user_id: input.userId, key: input.key },
    });

    // Only reachable if the record was swept between the failed insert and
    // this read. Treating it as in progress asks the client to retry, which is
    // the safe answer when we cannot tell what happened.
    if (existing === null) {
      return { outcome: 'in_progress' };
    }

    if (
      existing.endpoint !== input.endpoint ||
      existing.request_fingerprint !== input.fingerprint
    ) {
      return { outcome: 'conflict' };
    }

    if (existing.status === IdempotencyStatus.IN_PROGRESS) {
      return { outcome: 'in_progress' };
    }

    return {
      outcome: 'replay',
      responseBody: deserialise(existing.response_body),
    };
  }

  /** Stores the response so later retries can be answered without redoing it. */
  async complete(recordId: string, responseBody: unknown): Promise<void> {
    await this.repository.update(recordId, {
      status: IdempotencyStatus.COMPLETED,
      response_body: JSON.stringify(responseBody ?? null),
      completed_at: new Date(),
    });
  }

  /**
   * Drops a claim whose request failed.
   *
   * A failed attempt must not lock the key. If the claim stayed, a client that
   * hit a server error and retried, exactly what it should do, would be told
   * its request was already handled when nothing happened at all.
   */
  async release(recordId: string): Promise<void> {
    await this.repository.delete(recordId);
  }

  /** Deletes records older than the retention window. Returns how many went. */
  async deleteOlderThan(cutoff: Date): Promise<number> {
    const result = await this.repository.delete({
      created_at: LessThan(cutoff),
    });

    return result.affected ?? 0;
  }
}

/**
 * Reads back a stored response.
 *
 * Returns null rather than throwing if the stored text cannot be parsed. A
 * single damaged row should cost one replay, not turn every retry against that
 * key into a server error.
 */
function deserialise(stored: string | null): unknown {
  if (stored === null) {
    return null;
  }

  try {
    return JSON.parse(stored) as unknown;
  } catch {
    return null;
  }
}

function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const driverError = (error as { driverError?: { code?: unknown } })
    .driverError;

  return (
    driverError !== undefined &&
    typeof driverError.code === 'string' &&
    driverError.code === UNIQUE_VIOLATION
  );
}
