import { Injectable } from '@nestjs/common';
import { ThrottlerGuard, ThrottlerLimitDetail } from '@nestjs/throttler';
import { ErrorCode } from '../enums/error-code.enum';
import * as SYS_MSG from '../../constants/system.messages';
import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Rate limiting, with an error body that matches every other error.
 *
 * The stock guard throws an exception whose message is "ThrottlerException:
 * Too Many Requests", which is the library's internal wording leaking into a
 * public response. Overriding it keeps the API speaking with one voice, and
 * gives the caller a machine readable code like every other failure.
 */
@Injectable()
export class ThrottlerResponseGuard extends ThrottlerGuard {
  protected throwThrottlingException(
    _context: unknown,
    _detail: ThrottlerLimitDetail,
  ): Promise<void> {
    throw new HttpException(
      {
        code: ErrorCode.RATE_LIMIT_EXCEEDED,
        message: SYS_MSG.RATE_LIMIT_EXCEEDED,
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
