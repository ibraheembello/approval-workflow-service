/// <reference types="jest" />
import { DataSource, EntityManager } from 'typeorm';
import { Department } from '../../../common/enums/department.enum';
import { ErrorCode } from '../../../common/enums/error-code.enum';
import { SortOrder } from '../../../common/enums/sort-order.enum';
import { AuthenticatedUser } from '../../auth/interfaces/authenticated-user.interface';
import { UserRole } from '../../users/enums/user-role.enum';
import { RequestModelAction } from '../actions/request.action';
import { DecideRequestDto } from '../dto/decide-request.dto';
import { ListRequestsQueryDto } from '../dto/list-requests-query.dto';
import { Request } from '../entities/request.entity';
import { ActivityType } from '../enums/activity-type.enum';
import { DecisionOutcome } from '../enums/decision-outcome.enum';
import { RequestStatus } from '../enums/request-status.enum';
import { RequestsService } from './requests.service';

const REQUEST_ID = '11111111-1111-4111-8111-111111111111';

function user(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: 'reviewer-1',
    email: 'amina.reviewer@example.com',
    full_name: 'Amina Yusuf',
    role: UserRole.REVIEWER,
    department: Department.FINANCE,
    ...overrides,
  };
}

function requestRow(overrides: Partial<Request> = {}): Request {
  return {
    id: REQUEST_ID,
    title: 'Monitoring subscription',
    description: 'Annual subscription for alerting.',
    department: Department.FINANCE,
    amount: 4500,
    status: RequestStatus.SUBMITTED,
    requester_id: 'requester-1',
    version: 1,
    decided_at: null,
    created_at: new Date('2026-08-01T10:00:00.000Z'),
    updated_at: new Date('2026-08-01T10:00:00.000Z'),
    activities: [],
    ...overrides,
  } as unknown as Request;
}

function codeOf(error: unknown): string {
  const response = (error as { getResponse: () => unknown }).getResponse();
  return (response as { code: string }).code;
}

async function rejectionCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return codeOf(error);
  }

  throw new Error('expected the call to be refused, but it succeeded');
}

describe('RequestsService', () => {
  let requestAction: {
    lockById: jest.Mock;
    saveWithin: jest.Mock;
    createWithin: jest.Mock;
    findByIdWithHistory: jest.Mock;
    listPaginated: jest.Mock;
  };
  let activityAction: { appendWithin: jest.Mock };
  let queryRunner: {
    connect: jest.Mock;
    startTransaction: jest.Mock;
    commitTransaction: jest.Mock;
    rollbackTransaction: jest.Mock;
    release: jest.Mock;
    manager: EntityManager;
  };
  let service: RequestsService;

  beforeEach(() => {
    requestAction = {
      lockById: jest.fn(),
      saveWithin: jest.fn((_m: EntityManager, r: Request) =>
        Promise.resolve(r),
      ),
      createWithin: jest.fn(),
      findByIdWithHistory: jest.fn(),
      listPaginated: jest.fn(),
    };

    activityAction = { appendWithin: jest.fn().mockResolvedValue({}) };

    queryRunner = {
      connect: jest.fn().mockResolvedValue(undefined),
      startTransaction: jest.fn().mockResolvedValue(undefined),
      commitTransaction: jest.fn().mockResolvedValue(undefined),
      rollbackTransaction: jest.fn().mockResolvedValue(undefined),
      release: jest.fn().mockResolvedValue(undefined),
      manager: {} as EntityManager,
    };

    const dataSource = {
      createQueryRunner: jest.fn().mockReturnValue(queryRunner),
    } as unknown as DataSource;

    service = new RequestsService(
      dataSource,
      requestAction as unknown as RequestModelAction,
      activityAction,
    );
  });

  /** Most write paths re-read the request afterwards to build the response. */
  function stubDetailRead(row: Request = requestRow()): void {
    requestAction.findByIdWithHistory.mockResolvedValue({
      ...row,
      requester: { id: row.requester_id, full_name: 'Grace Adeyemi' },
      activities: [],
    });
  }

  function decideDto(
    outcome: DecisionOutcome,
    note = 'A sufficiently long reason.',
  ): DecideRequestDto {
    return { outcome, note };
  }

  describe('decide', () => {
    it('approves an open request and records one history entry', async () => {
      const row = requestRow();
      requestAction.lockById.mockResolvedValue(row);
      stubDetailRead(row);

      await service.decide(
        user(),
        REQUEST_ID,
        decideDto(DecisionOutcome.APPROVE),
      );

      expect(row.status).toBe(RequestStatus.APPROVED);
      expect(row.version).toBe(2);
      expect(row.decided_at).toBeInstanceOf(Date);

      expect(activityAction.appendWithin).toHaveBeenCalledTimes(1);
      expect(activityAction.appendWithin).toHaveBeenCalledWith(
        queryRunner.manager,
        expect.objectContaining({
          request_id: REQUEST_ID,
          actor_id: 'reviewer-1',
          type: ActivityType.APPROVED,
          from_status: RequestStatus.SUBMITTED,
          to_status: RequestStatus.APPROVED,
        }),
      );
      expect(queryRunner.commitTransaction).toHaveBeenCalledTimes(1);
    });

    // The lock is what makes two simultaneous decisions safe. Losing it would
    // let both read SUBMITTED and both pass the transition check.
    it('takes a row lock before reading the request', async () => {
      const row = requestRow();
      requestAction.lockById.mockResolvedValue(row);
      stubDetailRead(row);

      await service.decide(
        user(),
        REQUEST_ID,
        decideDto(DecisionOutcome.APPROVE),
      );

      expect(requestAction.lockById).toHaveBeenCalledWith(
        queryRunner.manager,
        REQUEST_ID,
      );
    });

    it('returns a request for correction without marking it decided', async () => {
      const row = requestRow();
      requestAction.lockById.mockResolvedValue(row);
      stubDetailRead(row);

      await service.decide(
        user(),
        REQUEST_ID,
        decideDto(DecisionOutcome.RETURN, 'Reduce the scope and resubmit.'),
      );

      expect(row.status).toBe(RequestStatus.RETURNED);
      expect(row.decided_at).toBeNull();
    });

    it('refuses a second decision on an already decided request', async () => {
      requestAction.lockById.mockResolvedValue(
        requestRow({ status: RequestStatus.APPROVED, decided_at: new Date() }),
      );

      await expect(
        rejectionCode(
          service.decide(user(), REQUEST_ID, decideDto(DecisionOutcome.REJECT)),
        ),
      ).resolves.toBe(ErrorCode.REQUEST_INVALID_TRANSITION);
    });

    it('refuses a decision on a returned request until it is resubmitted', async () => {
      requestAction.lockById.mockResolvedValue(
        requestRow({ status: RequestStatus.RETURNED }),
      );

      await expect(
        rejectionCode(
          service.decide(
            user(),
            REQUEST_ID,
            decideDto(DecisionOutcome.APPROVE),
          ),
        ),
      ).resolves.toBe(ErrorCode.REQUEST_INVALID_TRANSITION);
    });

    it('refuses a reviewer from another department', async () => {
      requestAction.lockById.mockResolvedValue(requestRow());

      // Not visible to them at all, so reported as not found rather than
      // confirming that the request exists.
      await expect(
        rejectionCode(
          service.decide(
            user({ department: Department.TECHNOLOGY }),
            REQUEST_ID,
            decideDto(DecisionOutcome.APPROVE),
          ),
        ),
      ).resolves.toBe(ErrorCode.REQUEST_NOT_FOUND);
    });

    it('refuses a reviewer deciding their own request', async () => {
      requestAction.lockById.mockResolvedValue(
        requestRow({ requester_id: 'reviewer-1' }),
      );

      await expect(
        rejectionCode(
          service.decide(
            user(),
            REQUEST_ID,
            decideDto(DecisionOutcome.APPROVE),
          ),
        ),
      ).resolves.toBe(ErrorCode.REQUEST_SELF_DECISION);
    });

    it('refuses an admin deciding their own request', async () => {
      requestAction.lockById.mockResolvedValue(
        requestRow({ requester_id: 'admin-1' }),
      );

      await expect(
        rejectionCode(
          service.decide(
            user({
              id: 'admin-1',
              role: UserRole.ADMIN,
              department: Department.OPERATIONS,
            }),
            REQUEST_ID,
            decideDto(DecisionOutcome.APPROVE),
          ),
        ),
      ).resolves.toBe(ErrorCode.REQUEST_SELF_DECISION);
    });

    it('reports a missing request as not found', async () => {
      requestAction.lockById.mockResolvedValue(null);

      await expect(
        rejectionCode(
          service.decide(
            user(),
            REQUEST_ID,
            decideDto(DecisionOutcome.APPROVE),
          ),
        ),
      ).resolves.toBe(ErrorCode.REQUEST_NOT_FOUND);
    });

    // Nothing may be half applied: a state change with no history entry would
    // be a hole in the audit trail.
    it('rolls back and writes no history when the save fails', async () => {
      requestAction.lockById.mockResolvedValue(requestRow());
      requestAction.saveWithin.mockRejectedValue(new Error('connection lost'));

      await expect(
        service.decide(user(), REQUEST_ID, decideDto(DecisionOutcome.APPROVE)),
      ).rejects.toThrow('connection lost');

      expect(queryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(queryRunner.commitTransaction).not.toHaveBeenCalled();
      expect(activityAction.appendWithin).not.toHaveBeenCalled();
    });

    it('rolls back when the history entry fails', async () => {
      requestAction.lockById.mockResolvedValue(requestRow());
      activityAction.appendWithin.mockRejectedValue(new Error('trigger fired'));

      await expect(
        service.decide(user(), REQUEST_ID, decideDto(DecisionOutcome.APPROVE)),
      ).rejects.toThrow('trigger fired');

      expect(queryRunner.rollbackTransaction).toHaveBeenCalledTimes(1);
      expect(queryRunner.commitTransaction).not.toHaveBeenCalled();
    });

    // A leaked connection is invisible until the pool is exhausted.
    it('releases the connection whether it succeeds or fails', async () => {
      const row = requestRow();
      requestAction.lockById.mockResolvedValue(row);
      stubDetailRead(row);

      await service.decide(
        user(),
        REQUEST_ID,
        decideDto(DecisionOutcome.APPROVE),
      );
      expect(queryRunner.release).toHaveBeenCalledTimes(1);

      requestAction.lockById.mockResolvedValue(null);
      await rejectionCode(
        service.decide(user(), REQUEST_ID, decideDto(DecisionOutcome.APPROVE)),
      );
      expect(queryRunner.release).toHaveBeenCalledTimes(2);
    });
  });

  describe('comment', () => {
    it('records a note without touching the request', async () => {
      const row = requestRow();
      requestAction.lockById.mockResolvedValue(row);
      stubDetailRead(row);

      await service.comment(user(), REQUEST_ID, { note: 'Budget confirmed.' });

      expect(row.status).toBe(RequestStatus.SUBMITTED);
      expect(row.version).toBe(1);
      expect(requestAction.saveWithin).not.toHaveBeenCalled();

      expect(activityAction.appendWithin).toHaveBeenCalledWith(
        queryRunner.manager,
        expect.objectContaining({
          type: ActivityType.COMMENTED,
          from_status: null,
          to_status: null,
          note: 'Budget confirmed.',
        }),
      );
    });

    it('allows a comment after a final decision', async () => {
      const row = requestRow({
        status: RequestStatus.APPROVED,
        decided_at: new Date(),
      });
      requestAction.lockById.mockResolvedValue(row);
      stubDetailRead(row);

      await expect(
        service.comment(user(), REQUEST_ID, { note: 'Invoice received.' }),
      ).resolves.toBeDefined();

      expect(row.status).toBe(RequestStatus.APPROVED);
    });

    it('refuses a comment from someone who cannot see the request', async () => {
      requestAction.lockById.mockResolvedValue(requestRow());

      await expect(
        rejectionCode(
          service.comment(
            user({ id: 'stranger', role: UserRole.REQUESTER }),
            REQUEST_ID,
            { note: 'Curious.' },
          ),
        ),
      ).resolves.toBe(ErrorCode.REQUEST_NOT_FOUND);
    });
  });

  describe('resubmit', () => {
    const requester = user({
      id: 'requester-1',
      role: UserRole.REQUESTER,
      department: Department.FINANCE,
    });

    it('puts a returned request back into review with amendments', async () => {
      const row = requestRow({ status: RequestStatus.RETURNED });
      requestAction.lockById.mockResolvedValue(row);
      stubDetailRead(row);

      await service.resubmit(requester, REQUEST_ID, {
        title: 'Reduced monitoring subscription',
        amount: 3200,
        note: 'Cut to two environments.',
      });

      expect(row.status).toBe(RequestStatus.SUBMITTED);
      expect(row.title).toBe('Reduced monitoring subscription');
      expect(row.amount).toBe(3200);
      // Untouched, because the caller did not send it.
      expect(row.description).toBe('Annual subscription for alerting.');
      expect(row.decided_at).toBeNull();
      expect(row.version).toBe(2);
    });

    it('accepts a resubmission with no changes at all', async () => {
      const row = requestRow({ status: RequestStatus.RETURNED });
      requestAction.lockById.mockResolvedValue(row);
      stubDetailRead(row);

      await expect(
        service.resubmit(requester, REQUEST_ID, {}),
      ).resolves.toBeDefined();

      expect(row.status).toBe(RequestStatus.SUBMITTED);
    });

    it('refuses to resubmit a request that was never returned', async () => {
      requestAction.lockById.mockResolvedValue(requestRow());

      await expect(
        rejectionCode(service.resubmit(requester, REQUEST_ID, {})),
      ).resolves.toBe(ErrorCode.REQUEST_INVALID_TRANSITION);
    });

    it('refuses anyone other than the original requester', async () => {
      requestAction.lockById.mockResolvedValue(
        requestRow({ status: RequestStatus.RETURNED }),
      );

      await expect(
        rejectionCode(service.resubmit(user(), REQUEST_ID, {})),
      ).resolves.toBe(ErrorCode.REQUEST_NOT_OWNER);
    });

    it('refuses an admin resubmitting on someone else’s behalf', async () => {
      requestAction.lockById.mockResolvedValue(
        requestRow({ status: RequestStatus.RETURNED }),
      );

      await expect(
        rejectionCode(
          service.resubmit(
            user({ id: 'admin-1', role: UserRole.ADMIN }),
            REQUEST_ID,
            {},
          ),
        ),
      ).resolves.toBe(ErrorCode.REQUEST_NOT_OWNER);
    });
  });

  describe('submit', () => {
    it('creates the request and its first history entry together', async () => {
      const created = requestRow();
      requestAction.createWithin.mockResolvedValue(created);
      stubDetailRead(created);

      await service.submit(user({ id: 'requester-1' }), {
        title: 'Monitoring subscription',
        description: 'Annual subscription for alerting.',
        department: Department.FINANCE,
        amount: 4500,
      });

      expect(activityAction.appendWithin).toHaveBeenCalledWith(
        queryRunner.manager,
        expect.objectContaining({
          type: ActivityType.SUBMITTED,
          from_status: null,
          to_status: RequestStatus.SUBMITTED,
        }),
      );
      expect(queryRunner.commitTransaction).toHaveBeenCalledTimes(1);
    });

    it('stores a missing amount as null rather than undefined', async () => {
      requestAction.createWithin.mockResolvedValue(requestRow());
      stubDetailRead();

      await service.submit(user({ id: 'requester-1' }), {
        title: 'Policy review',
        description: 'Quarterly review of the access policy.',
        department: Department.LEGAL,
      });

      expect(requestAction.createWithin).toHaveBeenCalledWith(
        queryRunner.manager,
        expect.objectContaining({ amount: null }),
      );
    });
  });

  describe('list', () => {
    function query(
      overrides: Partial<ListRequestsQueryDto> = {},
    ): ListRequestsQueryDto {
      return {
        page: 1,
        limit: 20,
        sortOrder: SortOrder.DESC,
        ...overrides,
      };
    }

    it('passes the caller scope down so filtering happens in SQL', async () => {
      requestAction.listPaginated.mockResolvedValue({ rows: [], total: 0 });

      await service.list(user(), query());

      expect(requestAction.listPaginated).toHaveBeenCalledWith(
        expect.objectContaining({
          scope: {
            actorId: 'reviewer-1',
            role: UserRole.REVIEWER,
            department: Department.FINANCE,
          },
        }),
      );
    });

    it('computes pagination from the total the database reported', async () => {
      requestAction.listPaginated.mockResolvedValue({
        rows: [
          {
            ...requestRow(),
            requester: { id: 'requester-1', full_name: 'Grace Adeyemi' },
          },
        ],
        total: 45,
      });

      const result = await service.list(user(), query({ limit: 20 }));

      expect(result.paginationMeta).toEqual({
        page: 1,
        limit: 20,
        total: 45,
        totalPages: 3,
      });
      expect(result.payload).toHaveLength(1);
    });

    it('reports zero pages when nothing matched, never one empty page', async () => {
      requestAction.listPaginated.mockResolvedValue({ rows: [], total: 0 });

      const result = await service.list(user(), query());

      expect(result.paginationMeta.totalPages).toBe(0);
      expect(result.payload).toEqual([]);
    });
  });

  describe('getById', () => {
    it('returns the request with its history for someone entitled to see it', async () => {
      stubDetailRead();

      const result = await service.getById(user(), REQUEST_ID);

      expect(result.id).toBe(REQUEST_ID);
      expect(result.requester.fullName).toBe('Grace Adeyemi');
    });

    it('reports a request in another department as not found', async () => {
      stubDetailRead();

      await expect(
        rejectionCode(
          service.getById(
            user({ department: Department.TECHNOLOGY }),
            REQUEST_ID,
          ),
        ),
      ).resolves.toBe(ErrorCode.REQUEST_NOT_FOUND);
    });

    it('reports a missing request as not found', async () => {
      requestAction.findByIdWithHistory.mockResolvedValue(null);

      await expect(
        rejectionCode(service.getById(user(), REQUEST_ID)),
      ).resolves.toBe(ErrorCode.REQUEST_NOT_FOUND);
    });
  });
});
