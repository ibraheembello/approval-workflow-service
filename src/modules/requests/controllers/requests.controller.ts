import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import {
  Envelope,
  PaginatedEnvelope,
} from '../../../common/interfaces/envelope.interface';
import * as SYS_MSG from '../../../constants/system.messages';
import { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';
import { Idempotent } from '../../idempotency/decorators/idempotent.decorator';
import { IdempotencyInterceptor } from '../../idempotency/interceptors/idempotency.interceptor';
import { UserRole } from '../../users/enums/user-role.enum';
import {
  CommentRequestDocs,
  DecideRequestDocs,
  GetRequestDocs,
  ListRequestsDocs,
  ResubmitRequestDocs,
  SubmitRequestDocs,
} from '../docs/requests-swagger.doc';
import { CommentRequestDto } from '../dto/comment-request.dto';
import { DecideRequestDto } from '../dto/decide-request.dto';
import { ListRequestsQueryDto } from '../dto/list-requests-query.dto';
import {
  RequestDetailDto,
  RequestSummaryDto,
} from '../dto/request-response.dto';
import { ResubmitRequestDto } from '../dto/resubmit-request.dto';
import { SubmitRequestDto } from '../dto/submit-request.dto';
import { RequestsService } from '../services/requests.service';

/** A tighter budget for writes than for reads. */
const WRITE_THROTTLE = { default: { limit: 30, ttl: 60_000 } };

@ApiTags('requests')
@ApiBearerAuth('bearer')
@Controller('requests')
export class RequestsController {
  constructor(private readonly requestsService: RequestsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle(WRITE_THROTTLE)
  // A retried submission must not raise the same request twice. Send an
  // Idempotency-Key and a repeat returns the original request instead.
  @Idempotent()
  @UseInterceptors(IdempotencyInterceptor)
  @SubmitRequestDocs()
  async submit(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() dto: SubmitRequestDto,
  ): Promise<Envelope<RequestDetailDto>> {
    const data = await this.requestsService.submit(actor, dto);

    return {
      statusCode: HttpStatus.CREATED,
      message: SYS_MSG.REQUEST_SUBMITTED,
      data,
    };
  }

  @Get()
  @ListRequestsDocs()
  async list(
    @CurrentUser() actor: AuthenticatedUser,
    @Query() query: ListRequestsQueryDto,
  ): Promise<PaginatedEnvelope<RequestSummaryDto>> {
    return this.requestsService.list(actor, query);
  }

  @Get(':id')
  @GetRequestDocs()
  async getOne(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Envelope<RequestDetailDto>> {
    const data = await this.requestsService.getById(actor, id);

    return {
      statusCode: HttpStatus.OK,
      message: SYS_MSG.REQUEST_RETRIEVED,
      data,
    };
  }

  /**
   * Restricted to reviewers and administrators as a first filter. Whether this
   * particular reviewer may decide this particular request also depends on
   * department and on who raised it, and that is settled by the decision
   * policy inside the service.
   */
  @Post(':id/decision')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.REVIEWER, UserRole.ADMIN)
  @Throttle(WRITE_THROTTLE)
  // The row lock already stops two decisions both being applied. This covers
  // the other failure: a reviewer whose connection dropped after the decision
  // succeeded, who would otherwise retry and receive a 422 indistinguishable
  // from a genuine refusal.
  @Idempotent()
  @UseInterceptors(IdempotencyInterceptor)
  @DecideRequestDocs()
  async decide(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideRequestDto,
  ): Promise<Envelope<RequestDetailDto>> {
    const data = await this.requestsService.decide(actor, id, dto);

    return {
      statusCode: HttpStatus.OK,
      message: SYS_MSG.REQUEST_DECISION_RECORDED,
      data,
    };
  }

  @Post(':id/resubmission')
  @HttpCode(HttpStatus.OK)
  @Throttle(WRITE_THROTTLE)
  @ResubmitRequestDocs()
  async resubmit(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ResubmitRequestDto,
  ): Promise<Envelope<RequestDetailDto>> {
    const data = await this.requestsService.resubmit(actor, id, dto);

    return {
      statusCode: HttpStatus.OK,
      message: SYS_MSG.REQUEST_RESUBMITTED,
      data,
    };
  }

  @Post(':id/comments')
  @HttpCode(HttpStatus.CREATED)
  @Throttle(WRITE_THROTTLE)
  @CommentRequestDocs()
  async comment(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CommentRequestDto,
  ): Promise<Envelope<RequestDetailDto>> {
    const data = await this.requestsService.comment(actor, id, dto);

    return {
      statusCode: HttpStatus.CREATED,
      message: SYS_MSG.REQUEST_COMMENT_ADDED,
      data,
    };
  }
}
