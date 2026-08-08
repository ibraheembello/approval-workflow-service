import { Request } from 'express';

/**
 * Reads the correlation id the HTTP logger assigned to this request.
 *
 * The same value appears on every log line for the request and is echoed in
 * both success and error response bodies. That is what lets an operator take
 * an id from a user report and find the exact request in the logs.
 */
export function readRequestId(request: Request): string | undefined {
  const id: unknown = (request as Request & { id?: unknown }).id;
  return typeof id === 'string' && id.length > 0 ? id : undefined;
}
