/**
 * Where a claimed idempotency key is in its life.
 *
 * The IN_PROGRESS state is what makes two identical requests arriving at the
 * same moment safe. The first claims the key, the second finds the claim and
 * is told to wait rather than being allowed to run the same operation again.
 */
export enum IdempotencyStatus {
  /** Claimed, and the original request is still running. */
  IN_PROGRESS = 'IN_PROGRESS',

  /** Finished successfully. The stored response is replayed to retries. */
  COMPLETED = 'COMPLETED',
}
