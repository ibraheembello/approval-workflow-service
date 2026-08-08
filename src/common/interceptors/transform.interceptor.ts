import {
  CallHandler,
  ExecutionContext,
  HttpStatus,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Observable, map } from 'rxjs';
import * as SYS_MSG from '../../constants/system.messages';
import {
  PaginatedEnvelope,
  SuccessResponse,
} from '../interfaces/envelope.interface';
import { readRequestId } from '../utils/request-id.util';

/**
 * Gives every successful response the same shape, so a client can parse any
 * endpoint the same way. Controllers return their payload and, where the
 * wording matters, a message. This interceptor supplies the rest.
 *
 * Three accepted return shapes:
 *
 *  1. `{ statusCode, message, data }`   an explicit envelope
 *  2. `{ paginationMeta, payload }`     a paginated list
 *  3. anything else                     treated as the data itself
 *
 * Errors never reach this interceptor. `HttpExceptionFilter` owns those.
 */
@Injectable()
export class TransformInterceptor<T> implements NestInterceptor<
  T,
  SuccessResponse<unknown>
> {
  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<SuccessResponse<unknown>> {
    const http = context.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();
    const requestId = readRequestId(request);

    return next.handle().pipe(
      map((value): SuccessResponse<unknown> => {
        const statusCode: HttpStatus = response.statusCode ?? HttpStatus.OK;

        if (isPaginated(value)) {
          return {
            success: true,
            statusCode,
            message: SYS_MSG.OPERATION_SUCCESSFUL,
            data: value.payload,
            meta: value.paginationMeta,
            requestId,
          };
        }

        if (isExplicitEnvelope(value)) {
          return {
            success: true,
            statusCode: value.statusCode,
            message: value.message,
            data: value.data ?? null,
            requestId,
          };
        }

        return {
          success: true,
          statusCode,
          message: SYS_MSG.OPERATION_SUCCESSFUL,
          data: value ?? null,
          requestId,
        };
      }),
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPaginated(value: unknown): value is PaginatedEnvelope<unknown> {
  return (
    isRecord(value) &&
    Array.isArray(value.payload) &&
    isRecord(value.paginationMeta)
  );
}

function isExplicitEnvelope(
  value: unknown,
): value is { statusCode: HttpStatus; message: string; data?: unknown } {
  return (
    isRecord(value) &&
    typeof value.statusCode === 'number' &&
    typeof value.message === 'string'
  );
}
