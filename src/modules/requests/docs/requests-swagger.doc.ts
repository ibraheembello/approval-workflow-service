import { HttpStatus, applyDecorators } from '@nestjs/common';
import { ApiOperation, ApiParam, ApiResponse } from '@nestjs/swagger';
import {
  RequestDetailDto,
  RequestSummaryDto,
} from '../dto/request-response.dto';

/**
 * Swagger descriptions for the request endpoints.
 *
 * Kept out of the controller so the controller stays readable as a list of
 * what the API does, rather than being buried under documentation decorators.
 * Each description names the error codes the endpoint can return, so the
 * generated documentation is enough to write a client against.
 */

const idParam = (): MethodDecorator =>
  ApiParam({
    name: 'id',
    format: 'uuid',
    description:
      'The request id. A value that is not a UUID is rejected as 400.',
  });

const unauthorised = (): MethodDecorator =>
  ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'AUTH_TOKEN_MISSING or AUTH_TOKEN_INVALID.',
  });

const notFound = (): MethodDecorator =>
  ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description:
      'REQUEST_NOT_FOUND. Returned both when no such request exists and when it belongs to a department you cannot see, so the response cannot be used to discover which ids are real.',
  });

export const SubmitRequestDocs = (): MethodDecorator =>
  applyDecorators(
    ApiOperation({
      summary: 'Submit a request for review',
      description:
        'Creates a request in SUBMITTED and records the first entry in its history. Any signed in user may submit, for any department.',
    }),
    ApiResponse({
      status: HttpStatus.CREATED,
      description: 'Request submitted.',
      type: RequestDetailDto,
    }),
    ApiResponse({
      status: HttpStatus.BAD_REQUEST,
      description: 'VALIDATION_FAILED. See details for the specific fields.',
    }),
    unauthorised(),
  );

export const ListRequestsDocs = (): MethodDecorator =>
  applyDecorators(
    ApiOperation({
      summary: 'List requests you are entitled to see',
      description:
        'Requesters see their own. Reviewers additionally see their department. Administrators see everything. Filters narrow the results and can never widen them. Paginated, newest first, with a maximum page size of 100.',
    }),
    ApiResponse({
      status: HttpStatus.OK,
      description: 'A page of requests, with pagination in meta.',
      type: [RequestSummaryDto],
    }),
    ApiResponse({
      status: HttpStatus.BAD_REQUEST,
      description:
        'VALIDATION_FAILED. A page size above 100 is rejected rather than quietly reduced.',
    }),
    unauthorised(),
  );

export const GetRequestDocs = (): MethodDecorator =>
  applyDecorators(
    ApiOperation({
      summary: 'View one request with its full history',
      description:
        'Returns the request and every entry in its append only activity history, oldest first.',
    }),
    idParam(),
    ApiResponse({
      status: HttpStatus.OK,
      description: 'The request and its history.',
      type: RequestDetailDto,
    }),
    unauthorised(),
    notFound(),
  );

export const DecideRequestDocs = (): MethodDecorator =>
  applyDecorators(
    ApiOperation({
      summary: 'Approve, reject, or return a request for correction',
      description:
        'Reviewers may decide requests in their own department; administrators in any. Nobody may decide a request they raised themselves. A reason is required when rejecting or returning. The request row is locked for the duration, so two decisions arriving at once cannot both succeed.',
    }),
    idParam(),
    ApiResponse({
      status: HttpStatus.OK,
      description: 'Decision recorded, with the updated request and history.',
      type: RequestDetailDto,
    }),
    ApiResponse({
      status: HttpStatus.BAD_REQUEST,
      description:
        'VALIDATION_FAILED. Most often a missing reason on a rejection or return.',
    }),
    unauthorised(),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description:
        'AUTH_INSUFFICIENT_ROLE, REQUEST_DIFFERENT_DEPARTMENT, or REQUEST_SELF_DECISION.',
    }),
    notFound(),
    ApiResponse({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      description:
        'REQUEST_INVALID_TRANSITION. The request is not open for a decision, usually because one has already been made. The message names the current state and what is possible from it.',
    }),
  );

export const ResubmitRequestDocs = (): MethodDecorator =>
  applyDecorators(
    ApiOperation({
      summary: 'Correct a returned request and put it back into review',
      description:
        'Only the person who raised the request may resubmit it, and only from RETURNED. Title, description and amount may be amended; department may not, because moving it would take the request away from the reviewer handling it. All fields are optional, since the correction may already have been made in a comment.',
    }),
    idParam(),
    ApiResponse({
      status: HttpStatus.OK,
      description: 'Back in review, with the updated request and history.',
      type: RequestDetailDto,
    }),
    unauthorised(),
    ApiResponse({
      status: HttpStatus.FORBIDDEN,
      description:
        'REQUEST_NOT_OWNER. Only the original requester may resubmit.',
    }),
    notFound(),
    ApiResponse({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      description:
        'REQUEST_INVALID_TRANSITION. Only a RETURNED request can be resubmitted.',
    }),
  );

export const CommentRequestDocs = (): MethodDecorator =>
  applyDecorators(
    ApiOperation({
      summary: 'Add a comment to a request',
      description:
        'Anyone who can see a request may comment on it, in any state, including after a decision. A comment is recorded in the history and never changes the request.',
    }),
    idParam(),
    ApiResponse({
      status: HttpStatus.CREATED,
      description: 'Comment added, with the request and its updated history.',
      type: RequestDetailDto,
    }),
    ApiResponse({
      status: HttpStatus.BAD_REQUEST,
      description: 'VALIDATION_FAILED. The note is missing or too long.',
    }),
    unauthorised(),
    notFound(),
  );
