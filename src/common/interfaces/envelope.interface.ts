import { HttpStatus } from '@nestjs/common';

/**
 * What a controller returns when it wants to set the message itself.
 * `TransformInterceptor` turns this into the final success response body.
 */
export interface Envelope<T> {
  statusCode: HttpStatus;
  message: string;
  data: T;
}

/** Paging information returned alongside every list response. */
export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/**
 * What a controller returns for a paginated list. `TransformInterceptor` lifts
 * `payload` into `data` and `paginationMeta` into `meta`.
 */
export interface PaginatedEnvelope<T> {
  paginationMeta: PaginationMeta;
  payload: T[];
}

/** The success body every endpoint actually sends over the wire. */
export interface SuccessResponse<T> {
  success: true;
  statusCode: HttpStatus;
  message: string;
  data: T;
  meta?: PaginationMeta;
  requestId?: string;
}

/** The failure body every endpoint actually sends over the wire. */
export interface ErrorResponse {
  success: false;
  statusCode: HttpStatus;
  code: string;
  message: string;
  details?: string[];
  requestId?: string;
  timestamp: string;
  path: string;
}
