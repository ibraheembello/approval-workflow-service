import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ErrorCode } from '../enums/error-code.enum';
import { ErrorResponse } from '../interfaces/envelope.interface';
import { readRequestId } from '../utils/request-id.util';
import * as SYS_MSG from '../../constants/system.messages';

/**
 * Turns every thrown error into one predictable response body.
 *
 * Two rules drive the design:
 *
 *  1. A client branches on `code`, so every error carries one. Exceptions
 *     thrown with a `{ code, message }` body keep their specific code, and
 *     anything else falls back to a sensible code for its status.
 *
 *  2. A 5xx never tells the client anything about the internals. The real
 *     cause, including the stack, goes to the log against the request id,
 *     and the client gets a generic message plus that id to quote.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<Request>();
    const requestId = readRequestId(request);

    const status = resolveStatus(exception);
    const isServerError = status >= HttpStatus.INTERNAL_SERVER_ERROR;

    const body: ErrorResponse = {
      success: false,
      statusCode: status,
      code: isServerError
        ? ErrorCode.INTERNAL_ERROR
        : resolveCode(exception, status),
      message: isServerError
        ? SYS_MSG.INTERNAL_ERROR
        : resolveMessage(exception, status),
      details: isServerError ? undefined : resolveDetails(exception),
      requestId,
      timestamp: new Date().toISOString(),
      path: request.originalUrl,
    };

    if (body.details === undefined) {
      delete body.details;
    }

    this.log(exception, status, request, requestId);

    response.status(status).json(body);
  }

  private log(
    exception: unknown,
    status: HttpStatus,
    request: Request,
    requestId: string | undefined,
  ): void {
    const context = {
      requestId,
      method: request.method,
      path: request.originalUrl,
      statusCode: status,
    };

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      // The only place the real cause is recorded. Never sent to the client.
      this.logger.error(
        context,
        exception instanceof Error ? exception.stack : String(exception),
      );
      return;
    }

    this.logger.warn({
      ...context,
      reason:
        exception instanceof Error ? exception.message : String(exception),
    });
  }
}

function resolveStatus(exception: unknown): HttpStatus {
  return exception instanceof HttpException
    ? exception.getStatus()
    : HttpStatus.INTERNAL_SERVER_ERROR;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Prefers the code an error factory attached to the exception body. Falls back
 * to a code derived from the status so no error is ever sent without one.
 */
function resolveCode(exception: unknown, status: HttpStatus): string {
  if (exception instanceof HttpException) {
    const body: unknown = exception.getResponse();
    if (isRecord(body) && typeof body.code === 'string') {
      return body.code;
    }
  }
  return DEFAULT_CODE_BY_STATUS[status] ?? ErrorCode.INTERNAL_ERROR;
}

function resolveMessage(exception: unknown, status: HttpStatus): string {
  if (exception instanceof HttpException) {
    const body: unknown = exception.getResponse();

    if (typeof body === 'string') {
      return body;
    }

    if (isRecord(body) && typeof body.message === 'string') {
      return body.message;
    }

    // The built in ValidationPipe reports an array of field errors here. The
    // array is surfaced separately as `details`, so the top level message stays
    // a single readable sentence.
    if (isRecord(body) && Array.isArray(body.message)) {
      return SYS_MSG.VALIDATION_FAILED;
    }
  }

  return DEFAULT_MESSAGE_BY_STATUS[status] ?? SYS_MSG.INTERNAL_ERROR;
}

/** The per field validation errors, when the exception carries them. */
function resolveDetails(exception: unknown): string[] | undefined {
  if (!(exception instanceof HttpException)) {
    return undefined;
  }

  const body: unknown = exception.getResponse();
  if (isRecord(body) && Array.isArray(body.message)) {
    const entries = body.message.filter(
      (entry): entry is string => typeof entry === 'string',
    );
    return entries.length > 0 ? entries : undefined;
  }

  return undefined;
}

const DEFAULT_CODE_BY_STATUS: Partial<Record<HttpStatus, string>> = {
  [HttpStatus.BAD_REQUEST]: ErrorCode.VALIDATION_FAILED,
  [HttpStatus.UNAUTHORIZED]: ErrorCode.UNAUTHENTICATED,
  [HttpStatus.FORBIDDEN]: ErrorCode.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ErrorCode.ROUTE_NOT_FOUND,
  [HttpStatus.TOO_MANY_REQUESTS]: ErrorCode.RATE_LIMIT_EXCEEDED,
};

const DEFAULT_MESSAGE_BY_STATUS: Partial<Record<HttpStatus, string>> = {
  [HttpStatus.BAD_REQUEST]: SYS_MSG.VALIDATION_FAILED,
  [HttpStatus.UNAUTHORIZED]: SYS_MSG.UNAUTHENTICATED,
  [HttpStatus.FORBIDDEN]: SYS_MSG.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: SYS_MSG.ROUTE_NOT_FOUND,
  [HttpStatus.TOO_MANY_REQUESTS]: SYS_MSG.RATE_LIMIT_EXCEEDED,
};
