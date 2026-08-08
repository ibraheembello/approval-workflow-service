import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Department } from '../../../common/enums/department.enum';
import { SortOrder } from '../../../common/enums/sort-order.enum';
import { UserRole } from '../../users/enums/user-role.enum';
import { Request } from '../entities/request.entity';
import { RequestStatus } from '../enums/request-status.enum';

/** What the caller is allowed to see, expressed once and applied to every read. */
export interface VisibilityScope {
  actorId: string;
  role: UserRole;
  department: Department;
}

export interface ListRequestsCriteria {
  scope: VisibilityScope;
  page: number;
  limit: number;
  status?: RequestStatus;
  department?: Department;
  sortOrder: SortOrder;
}

/**
 * All database access for requests.
 *
 * Reads go through the repository. Writes that must be atomic take an
 * EntityManager, so the caller controls the transaction and every write in one
 * command lands or rolls back together.
 */
@Injectable()
export class RequestModelAction {
  constructor(
    @InjectRepository(Request)
    private readonly repository: Repository<Request>,
  ) {}

  /**
   * Reads a request and holds a lock on the row until the transaction ends.
   *
   * This is what makes two decisions arriving at the same moment safe. The
   * second one waits here, and by the time it reads the row it sees the first
   * decision already applied, so the state machine rejects it. Without the
   * lock both would read SUBMITTED, both would pass the check, and the second
   * would quietly overwrite the first.
   */
  async lockById(manager: EntityManager, id: string): Promise<Request | null> {
    return manager
      .createQueryBuilder(Request, 'request')
      .setLock('pessimistic_write')
      .where('request.id = :id', { id })
      .getOne();
  }

  /** Persists a request inside the caller's transaction. */
  async saveWithin(manager: EntityManager, request: Request): Promise<Request> {
    return manager.save(Request, request);
  }

  /** Creates a request inside the caller's transaction. */
  async createWithin(
    manager: EntityManager,
    values: Pick<
      Request,
      'title' | 'description' | 'department' | 'amount' | 'requester_id'
    >,
  ): Promise<Request> {
    const request = manager.create(Request, {
      ...values,
      status: RequestStatus.SUBMITTED,
      version: 1,
      decided_at: null,
    });

    return manager.save(Request, request);
  }

  /**
   * Reads one request with its full history and the name of everyone involved.
   *
   * A single query with joins. Loading the activities separately, or the actor
   * of each activity separately, would turn one round trip into one per row.
   */
  async findByIdWithHistory(id: string): Promise<Request | null> {
    return this.repository
      .createQueryBuilder('request')
      .leftJoinAndSelect('request.requester', 'requester')
      .leftJoinAndSelect('request.activities', 'activity')
      .leftJoinAndSelect('activity.actor', 'actor')
      .where('request.id = :id', { id })
      .getOne();
  }

  /** Reads a request with only its requester, for permission checks. */
  async findById(id: string): Promise<Request | null> {
    return this.repository
      .createQueryBuilder('request')
      .leftJoinAndSelect('request.requester', 'requester')
      .where('request.id = :id', { id })
      .getOne();
  }

  /**
   * Lists requests the caller is entitled to see.
   *
   * Visibility is applied in SQL rather than by filtering in memory, so a
   * caller can never be sent a page that is mostly rows they are not allowed
   * to see, and the total count reflects what they can actually reach.
   */
  async listPaginated(
    criteria: ListRequestsCriteria,
  ): Promise<{ rows: Request[]; total: number }> {
    const query = this.repository
      .createQueryBuilder('request')
      .leftJoinAndSelect('request.requester', 'requester');

    applyVisibility(query, criteria.scope);

    if (criteria.status !== undefined) {
      query.andWhere('request.status = :status', { status: criteria.status });
    }

    if (criteria.department !== undefined) {
      query.andWhere('request.department = :department', {
        department: criteria.department,
      });
    }

    // Ordered by id as well as time, so two requests created in the same
    // millisecond keep a stable order and cannot swap between pages.
    const [rows, total] = await query
      .orderBy('request.created_at', criteria.sortOrder)
      .addOrderBy('request.id', criteria.sortOrder)
      .skip((criteria.page - 1) * criteria.limit)
      .take(criteria.limit)
      .getManyAndCount();

    return { rows, total };
  }
}

/**
 * Adds the visibility rule to a query.
 *
 * Mirrors canViewRequest in the domain policy: administrators see everything,
 * anyone sees what they raised, and reviewers additionally see their own
 * department. The two are tested against each other so they cannot drift.
 */
function applyVisibility(
  query: {
    andWhere: (condition: string, parameters?: Record<string, unknown>) => void;
  },
  scope: VisibilityScope,
): void {
  if (scope.role === UserRole.ADMIN) {
    return;
  }

  if (scope.role === UserRole.REVIEWER) {
    query.andWhere(
      '(request.requester_id = :actorId OR request.department = :actorDepartment)',
      { actorId: scope.actorId, actorDepartment: scope.department },
    );
    return;
  }

  query.andWhere('request.requester_id = :actorId', { actorId: scope.actorId });
}
