import { BadRequestException, ConflictException } from '@nestjs/common';
import { ErrorCode } from '../../../common/enums/error-code.enum';
import * as SYS_MSG from '../../../constants/system.messages';

/** 400 when the header is present but not a usable key. */
export const idempotencyKeyInvalid = (): BadRequestException =>
  new BadRequestException({
    code: ErrorCode.IDEMPOTENCY_KEY_INVALID,
    message: SYS_MSG.IDEMPOTENCY_KEY_INVALID,
  });

/**
 * 409 when a key is reused for a different endpoint or a different body.
 *
 * Refused rather than replayed. A retry is by definition the same request, so
 * a key arriving with different content is a client bug, and answering it with
 * the earlier response would hide that bug behind an apparent success.
 */
export const idempotencyKeyReused = (): ConflictException =>
  new ConflictException({
    code: ErrorCode.IDEMPOTENCY_KEY_REUSED,
    message: SYS_MSG.IDEMPOTENCY_KEY_REUSED,
  });

/**
 * 409 when the first request holding this key has not finished.
 *
 * This is the answer to two identical requests arriving at the same instant.
 * One does the work; the other is told to retry rather than being allowed to
 * perform the same operation a second time.
 */
export const idempotencyRequestInProgress = (): ConflictException =>
  new ConflictException({
    code: ErrorCode.IDEMPOTENCY_REQUEST_IN_PROGRESS,
    message: SYS_MSG.IDEMPOTENCY_REQUEST_IN_PROGRESS,
  });
