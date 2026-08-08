import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { ErrorCode } from '../src/common/enums/error-code.enum';
import { DecisionOutcome } from '../src/modules/requests/enums/decision-outcome.enum';
import { RequestStatus } from '../src/modules/requests/enums/request-status.enum';
import {
  ACCOUNTS,
  API,
  Session,
  decide,
  errorCode,
  signIn,
  submitRequest,
} from './helpers/api-client';
import {
  TestContext,
  createTestApp,
  resetWorkflowTables,
} from './helpers/test-app';

/**
 * Duplicate decisions, sequentially and simultaneously.
 *
 * The sequential test documents the intended behaviour readably. It is not
 * enough on its own: it would still pass with the row lock deleted, because
 * the second call reads a request that has already changed. Only the
 * concurrent tests exercise the lock, which is the mechanism the whole
 * integrity claim rests on.
 *
 * They assert on the aggregate outcome, one success and one history entry,
 * rather than on which caller wins. Asserting on the winner would make them
 * depend on scheduling and turn them flaky.
 */
describe('concurrent decisions (e2e)', () => {
  let context: TestContext;
  let app: INestApplication;
  let dataSource: DataSource;
  let requester: Session;
  let reviewer: Session;
  let admin: Session;

  beforeAll(async () => {
    context = await createTestApp();
    app = context.app;
    dataSource = context.dataSource;

    requester = await signIn(app, ACCOUNTS.requesterFinance);
    reviewer = await signIn(app, ACCOUNTS.reviewerFinance);
    admin = await signIn(app, ACCOUNTS.admin);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetWorkflowTables(dataSource);
  });

  async function countDecisions(requestId: string): Promise<number> {
    const rows = await dataSource.query<{ count: string }[]>(
      `SELECT count(*)::int AS count FROM request_activities
       WHERE request_id = $1 AND type IN ('APPROVED', 'REJECTED', 'RETURNED')`,
      [requestId],
    );

    return Number(rows[0].count);
  }

  async function readRequest(
    requestId: string,
  ): Promise<{ status: string; version: number }> {
    const rows = await dataSource.query<{ status: string; version: number }[]>(
      'SELECT status, version FROM requests WHERE id = $1',
      [requestId],
    );

    return rows[0];
  }

  describe('one after another', () => {
    it('accepts the first decision and refuses the second', async () => {
      const id = await submitRequest(app, requester);

      await decide(app, reviewer, id, DecisionOutcome.APPROVE).expect(200);

      const second = await decide(
        app,
        reviewer,
        id,
        DecisionOutcome.APPROVE,
      ).expect(422);

      expect(errorCode(second.body)).toBe(ErrorCode.REQUEST_INVALID_TRANSITION);
      expect(await countDecisions(id)).toBe(1);
    });
  });

  describe('all at once', () => {
    it('lets exactly one of six simultaneous approvals through', async () => {
      const id = await submitRequest(app, requester);

      const responses = await Promise.all(
        Array.from({ length: 6 }, () =>
          decide(app, reviewer, id, DecisionOutcome.APPROVE),
        ),
      );

      const statuses = responses.map((response) => response.status);
      expect(statuses.filter((status) => status === 200)).toHaveLength(1);
      expect(statuses.filter((status) => status === 422)).toHaveLength(5);
    });

    it('records exactly one decision, whatever the timing', async () => {
      const id = await submitRequest(app, requester);

      await Promise.all(
        Array.from({ length: 6 }, () =>
          decide(app, reviewer, id, DecisionOutcome.APPROVE),
        ),
      );

      expect(await countDecisions(id)).toBe(1);
    });

    // Two increments would mean the state changed twice, which is exactly the
    // lost update the lock exists to prevent.
    it('moves the version exactly once', async () => {
      const id = await submitRequest(app, requester);

      await Promise.all(
        Array.from({ length: 6 }, () =>
          decide(app, reviewer, id, DecisionOutcome.APPROVE),
        ),
      );

      const stored = await readRequest(id);
      expect(stored.version).toBe(2);
      expect(stored.status).toBe(RequestStatus.APPROVED);
    });

    /**
     * The most dangerous version of the race. Without the lock, an approval
     * and a rejection arriving together could both read SUBMITTED, both pass
     * the transition check, and the request would end in whichever state
     * happened to be written last, with two conflicting decisions on record.
     */
    it('refuses to let an approval and a rejection both land', async () => {
      const id = await submitRequest(app, requester);

      const responses = await Promise.all([
        decide(app, reviewer, id, DecisionOutcome.APPROVE),
        decide(app, reviewer, id, DecisionOutcome.REJECT, 'Not this quarter.'),
        decide(app, reviewer, id, DecisionOutcome.RETURN, 'Needs more detail.'),
      ]);

      expect(
        responses.filter((response) => response.status === 200),
      ).toHaveLength(1);
      expect(await countDecisions(id)).toBe(1);

      // Whichever won, the stored state matches the single recorded decision.
      const stored = await readRequest(id);
      const rows = await dataSource.query<{ to_status: string }[]>(
        `SELECT to_status FROM request_activities
         WHERE request_id = $1 AND type IN ('APPROVED', 'REJECTED', 'RETURNED')`,
        [id],
      );
      expect(stored.status).toBe(rows[0].to_status);
    });

    it('holds when two different reviewers decide at the same instant', async () => {
      const id = await submitRequest(app, requester);

      const responses = await Promise.all([
        decide(app, reviewer, id, DecisionOutcome.APPROVE),
        decide(app, admin, id, DecisionOutcome.APPROVE),
      ]);

      expect(
        responses.filter((response) => response.status === 200),
      ).toHaveLength(1);
      expect(await countDecisions(id)).toBe(1);
    });

    // Locks are per request, so unrelated requests must not queue behind each
    // other. A lock on the wrong scope would serialise the whole service.
    it('does not let one request block decisions on another', async () => {
      const first = await submitRequest(app, requester, { title: 'First one' });
      const second = await submitRequest(app, requester, {
        title: 'Second one',
      });

      const responses = await Promise.all([
        decide(app, reviewer, first, DecisionOutcome.APPROVE),
        decide(app, reviewer, second, DecisionOutcome.APPROVE),
      ]);

      expect(responses.map((response) => response.status)).toEqual([200, 200]);
      expect(await countDecisions(first)).toBe(1);
      expect(await countDecisions(second)).toBe(1);
    });
  });

  describe('concurrent comments', () => {
    // Comments do not move the request, so unlike decisions every one of them
    // should be recorded. If the command path treated a comment as a state
    // change, four of these five would be lost.
    it('records every comment sent at the same instant', async () => {
      const id = await submitRequest(app, requester);

      const responses = await Promise.all(
        Array.from({ length: 5 }, (_value, index) =>
          request(app.getHttpServer())
            .post(`${API}/requests/${id}/comments`)
            .set('Authorization', `Bearer ${reviewer.token}`)
            .send({ note: `Concurrent note number ${index + 1}.` }),
        ),
      );

      expect(responses.map((response) => response.status)).toEqual([
        201, 201, 201, 201, 201,
      ]);

      const rows = await dataSource.query<{ count: string }[]>(
        `SELECT count(*)::int AS count FROM request_activities
         WHERE request_id = $1 AND type = 'COMMENTED'`,
        [id],
      );
      expect(Number(rows[0].count)).toBe(5);

      // None of them moved the request or bumped its version.
      const stored = await readRequest(id);
      expect(stored.status).toBe(RequestStatus.SUBMITTED);
      expect(stored.version).toBe(1);
    });
  });
});
