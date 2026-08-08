import { Injectable, Logger } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { PaginatedEnvelope } from '../../../common/interfaces/envelope.interface';
import { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';
import { RequestModelAction } from '../actions/request.action';
import { RequestActivityModelAction } from '../actions/request-activity.action';
import {
  PolicyResult,
  canCommentOnRequest,
  canDecideRequest,
  canResubmitRequest,
  canViewRequest,
} from '../domain/decision-policy';
import {
  DECISION_ACTIVITY_TYPE,
  DECISION_TARGET_STATUS,
  canTransition,
  isTerminal,
} from '../domain/request-state-machine';
import { CommentRequestDto } from '../dto/comment-request.dto';
import { DecideRequestDto } from '../dto/decide-request.dto';
import { ListRequestsQueryDto } from '../dto/list-requests-query.dto';
import {
  RequestDetailDto,
  RequestSummaryDto,
} from '../dto/request-response.dto';
import { ResubmitRequestDto } from '../dto/resubmit-request.dto';
import { SubmitRequestDto } from '../dto/submit-request.dto';
import { Request } from '../entities/request.entity';
import { ActivityType } from '../enums/activity-type.enum';
import { RequestStatus } from '../enums/request-status.enum';
import {
  policyDenial,
  requestInvalidTransition,
  requestNotFound,
} from '../exceptions/request.errors';
import {
  toRequestDetail,
  toRequestSummary,
} from '../utils/request-mapper.util';

/**
 * Describes one change to an existing request.
 *
 * Everything that modifies a request goes through executeRequestCommand with
 * one of these. That is what guarantees the row is locked, the policy is
 * checked, the transition is legal and the history is written, on every path,
 * without each method having to remember all four.
 */
interface RequestCommand {
  actor: AuthenticatedUser;
  requestId: string;

  /** The permission this action needs, beyond simply seeing the request. */
  authorise: (request: Request) => PolicyResult;

  /** Where the request should end up. Omitted by actions that do not move it. */
  toStatus?: RequestStatus;

  /** What to record in the history. */
  activityType: ActivityType;

  /** The reviewer's reason or the requester's note. */
  note: string | null;

  /** Field changes to apply, for actions that amend the request. */
  amend?: (request: Request) => void;
}

@Injectable()
export class RequestsService {
  private readonly logger = new Logger(RequestsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly requestAction: RequestModelAction,
    private readonly activityAction: RequestActivityModelAction,
  ) {}

  /**
   * Raises a new request, already in review.
   *
   * Not routed through executeRequestCommand, because there is no existing row
   * to lock, no current state to transition from and no permission to check
   * beyond being signed in. It still writes the request and its first history
   * entry in one transaction.
   */
  async submit(
    actor: AuthenticatedUser,
    dto: SubmitRequestDto,
  ): Promise<RequestDetailDto> {
    const created = await this.inTransaction(async (manager) => {
      const request = await this.requestAction.createWithin(manager, {
        title: dto.title,
        description: dto.description,
        department: dto.department,
        amount: dto.amount ?? null,
        requester_id: actor.id,
      });

      await this.activityAction.appendWithin(manager, {
        request_id: request.id,
        actor_id: actor.id,
        type: ActivityType.SUBMITTED,
        // No previous state, because there was no request before this.
        from_status: null,
        to_status: RequestStatus.SUBMITTED,
        note: null,
      });

      return request;
    });

    this.logger.log({
      event: 'request.submitted',
      requestId: created.id,
      actorId: actor.id,
      department: created.department,
    });

    return this.getById(actor, created.id);
  }

  /** Approves, rejects, or returns a request for correction. */
  async decide(
    actor: AuthenticatedUser,
    requestId: string,
    dto: DecideRequestDto,
  ): Promise<RequestDetailDto> {
    await this.executeRequestCommand({
      actor,
      requestId,
      authorise: (request) => canDecideRequest(actor, request),
      toStatus: DECISION_TARGET_STATUS[dto.outcome],
      activityType: DECISION_ACTIVITY_TYPE[dto.outcome],
      note: dto.note ?? null,
    });

    this.logger.log({
      event: 'request.decided',
      requestId,
      actorId: actor.id,
      outcome: dto.outcome,
    });

    return this.getById(actor, requestId);
  }

  /** Puts a returned request back into review, with any corrections. */
  async resubmit(
    actor: AuthenticatedUser,
    requestId: string,
    dto: ResubmitRequestDto,
  ): Promise<RequestDetailDto> {
    await this.executeRequestCommand({
      actor,
      requestId,
      authorise: (request) => canResubmitRequest(actor, request),
      toStatus: RequestStatus.SUBMITTED,
      activityType: ActivityType.RESUBMITTED,
      note: dto.note ?? null,
      amend: (request) => {
        // Only fields the caller actually sent. An absent field means "leave
        // it alone", which is different from sending an empty one.
        if (dto.title !== undefined) {
          request.title = dto.title;
        }
        if (dto.description !== undefined) {
          request.description = dto.description;
        }
        if (dto.amount !== undefined) {
          request.amount = dto.amount;
        }
      },
    });

    this.logger.log({
      event: 'request.resubmitted',
      requestId,
      actorId: actor.id,
    });

    return this.getById(actor, requestId);
  }

  /**
   * Adds a note without moving the request.
   *
   * Goes through the same command path as a decision so the entry is written
   * with the same guarantees, but supplies no target status, which is what
   * marks it as a comment.
   */
  async comment(
    actor: AuthenticatedUser,
    requestId: string,
    dto: CommentRequestDto,
  ): Promise<RequestDetailDto> {
    await this.executeRequestCommand({
      actor,
      requestId,
      authorise: (request) => canCommentOnRequest(actor, request),
      activityType: ActivityType.COMMENTED,
      note: dto.note,
    });

    return this.getById(actor, requestId);
  }

  /** Reads one request with its full history. */
  async getById(
    actor: AuthenticatedUser,
    requestId: string,
  ): Promise<RequestDetailDto> {
    const request = await this.requestAction.findByIdWithHistory(requestId);

    if (request === null) {
      throw requestNotFound();
    }

    const visibility = canViewRequest(actor, request);

    if (!visibility.allowed) {
      // Reported as not found, so the response cannot be used to confirm that
      // a request exists in another department.
      throw policyDenial(visibility.reason);
    }

    return toRequestDetail(request);
  }

  /** Lists the requests this caller is entitled to see. */
  async list(
    actor: AuthenticatedUser,
    query: ListRequestsQueryDto,
  ): Promise<PaginatedEnvelope<RequestSummaryDto>> {
    const { rows, total } = await this.requestAction.listPaginated({
      scope: {
        actorId: actor.id,
        role: actor.role,
        department: actor.department,
      },
      page: query.page,
      limit: query.limit,
      status: query.status,
      department: query.department,
      sortOrder: query.sortOrder,
    });

    return {
      paginationMeta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / query.limit),
      },
      payload: rows.map(toRequestSummary),
    };
  }

  /**
   * The single path by which an existing request changes.
   *
   * In one transaction it locks the row, confirms the caller may see it,
   * confirms they may perform this particular action, confirms the state
   * machine allows the move, applies the change and appends exactly one
   * history entry.
   *
   * Keeping all of that here rather than repeating it in four methods is what
   * makes it impossible to add an action that forgets the lock or the history
   * entry. That is the same guarantee the append only trigger protects from
   * the other side.
   */
  private async executeRequestCommand(
    command: RequestCommand,
  ): Promise<Request> {
    return this.inTransaction(async (manager) => {
      const request = await this.requestAction.lockById(
        manager,
        command.requestId,
      );

      if (request === null) {
        throw requestNotFound();
      }

      // Visibility is checked before the specific permission, so someone who
      // cannot see the request is told it does not exist rather than being
      // told which rule they broke.
      const visibility = canViewRequest(command.actor, request);
      if (!visibility.allowed) {
        throw policyDenial(visibility.reason);
      }

      const permitted = command.authorise(request);
      if (!permitted.allowed) {
        throw policyDenial(permitted.reason);
      }

      const fromStatus = request.status;

      if (command.toStatus !== undefined) {
        if (!canTransition(fromStatus, command.toStatus)) {
          throw requestInvalidTransition(fromStatus, command.toStatus);
        }

        command.amend?.(request);

        request.status = command.toStatus;
        request.version += 1;
        // Set when the request reaches a final state and cleared when it
        // returns to review, which is the invariant the schema also checks.
        request.decided_at = isTerminal(command.toStatus) ? new Date() : null;

        await this.requestAction.saveWithin(manager, request);
      }

      await this.activityAction.appendWithin(manager, {
        request_id: request.id,
        actor_id: command.actor.id,
        type: command.activityType,
        // A comment records that something was said without moving the
        // request, so it carries no states at all.
        from_status: command.toStatus === undefined ? null : fromStatus,
        to_status: command.toStatus ?? null,
        note: command.note,
      });

      return request;
    });
  }

  /**
   * Runs work in a transaction, committing on success and rolling back on any
   * error.
   *
   * The connection is released in a finally block, so a failure cannot leak a
   * connection out of the pool. Nothing slow belongs inside: the row lock is
   * held until commit, so every extra millisecond in here is a millisecond
   * that concurrent decisions on the same request spend waiting.
   */
  private async inTransaction<T>(
    work: (manager: EntityManager) => Promise<T>,
  ): Promise<T> {
    const queryRunner = this.dataSource.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const result = await work(queryRunner.manager);
      await queryRunner.commitTransaction();
      return result;
    } catch (error) {
      await queryRunner.rollbackTransaction();
      throw error;
    } finally {
      await queryRunner.release();
    }
  }
}
