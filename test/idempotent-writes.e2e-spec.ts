import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { Department } from '../src/common/enums/department.enum';
import { ErrorCode } from '../src/common/enums/error-code.enum';
import { DecisionOutcome } from '../src/modules/requests/enums/decision-outcome.enum';
import { RequestStatus } from '../src/modules/requests/enums/request-status.enum';
import {
  ACCOUNTS,
  API,
  Session,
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
 * Repeat request safety.
 *
 * The row lock stops two decisions from both being applied. It cannot help a
 * reviewer whose connection dropped after the decision succeeded: that client
 * retries, finds the request already decided, and receives a 422 it cannot
 * tell apart from a genuine refusal. These tests cover that second failure.
 */
describe('idempotent writes (e2e)', () => {
  let context: TestContext;
  let app: INestApplication;
  let dataSource: DataSource;
  let requester: Session;
  let otherRequester: Session;
  let reviewer: Session;

  let keyCounter = 0;
  const nextKey = (): string => `e2e-key-${(keyCounter += 1)}-${Date.now()}`;

  beforeAll(async () => {
    context = await createTestApp();
    app = context.app;
    dataSource = context.dataSource;

    requester = await signIn(app, ACCOUNTS.requesterFinance);
    otherRequester = await signIn(app, ACCOUNTS.requesterTechnology);
    reviewer = await signIn(app, ACCOUNTS.reviewerFinance);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetWorkflowTables(dataSource);
  });

  const submitBody = {
    title: 'Monitoring subscription for the payments team',
    description: 'Annual subscription covering alerting and uptime checks.',
    department: Department.FINANCE,
    amount: 4500,
  };

  const postSubmit = (session: Session, key?: string): request.Test => {
    const call = request(app.getHttpServer())
      .post(`${API}/requests`)
      .set('Authorization', `Bearer ${session.token}`);

    return (key === undefined ? call : call.set('Idempotency-Key', key)).send(
      submitBody,
    );
  };

  const postDecision = (
    session: Session,
    requestId: string,
    key: string,
    outcome: DecisionOutcome = DecisionOutcome.APPROVE,
  ): request.Test =>
    request(app.getHttpServer())
      .post(`${API}/requests/${requestId}/decision`)
      .set('Authorization', `Bearer ${session.token}`)
      .set('Idempotency-Key', key)
      .send({ outcome });

  async function countRequests(): Promise<number> {
    const rows = await dataSource.query<{ count: string }[]>(
      'SELECT count(*)::int AS count FROM requests',
    );
    return Number(rows[0].count);
  }

  describe('retried submissions', () => {
    it('creates one request, not two', async () => {
      const key = nextKey();

      const first = await postSubmit(requester, key).expect(201);
      const second = await postSubmit(requester, key).expect(201);

      expect(second.body.data.id).toBe(first.body.data.id);
      expect(await countRequests()).toBe(1);
    });

    it('marks the retry as a replay so the client can tell', async () => {
      const key = nextKey();

      const first = await postSubmit(requester, key).expect(201);
      const second = await postSubmit(requester, key).expect(201);

      expect(first.headers['idempotency-replayed']).toBeUndefined();
      expect(second.headers['idempotency-replayed']).toBe('true');
    });

    it('replays the original body, not a fresh one', async () => {
      const key = nextKey();

      const first = await postSubmit(requester, key).expect(201);
      const second = await postSubmit(requester, key).expect(201);

      expect(second.body.data.createdAt).toBe(first.body.data.createdAt);
      expect(second.body.data.version).toBe(first.body.data.version);
    });

    it('creates two requests when no key is sent', async () => {
      await postSubmit(requester).expect(201);
      await postSubmit(requester).expect(201);

      expect(await countRequests()).toBe(2);
    });

    // A retry is by definition the same request. Different content is a client
    // bug, and replaying would hide it behind an apparent success.
    it('refuses a key reused with a different body', async () => {
      const key = nextKey();
      await postSubmit(requester, key).expect(201);

      const response = await request(app.getHttpServer())
        .post(`${API}/requests`)
        .set('Authorization', `Bearer ${requester.token}`)
        .set('Idempotency-Key', key)
        .send({ ...submitBody, title: 'A completely different request' })
        .expect(409);

      expect(errorCode(response.body)).toBe(ErrorCode.IDEMPOTENCY_KEY_REUSED);
      expect(await countRequests()).toBe(1);
    });

    // Two clients choosing the same key is likely. Without per user scoping,
    // one of them would be handed the other's response.
    it('keeps keys separate between users', async () => {
      const key = nextKey();

      const mine = await postSubmit(requester, key).expect(201);
      const theirs = await postSubmit(otherRequester, key).expect(201);

      expect(theirs.body.data.id).not.toBe(mine.body.data.id);
      expect(await countRequests()).toBe(2);
    });

    it.each([
      ['too short', 'abc'],
      ['containing a space', 'not a valid key'],
      ['containing a slash', 'bad/key/value'],
    ])('refuses a key %s', async (_label, key) => {
      const response = await postSubmit(requester, key).expect(400);

      expect(errorCode(response.body)).toBe(ErrorCode.IDEMPOTENCY_KEY_INVALID);
      expect(await countRequests()).toBe(0);
    });
  });

  describe('retried decisions', () => {
    it('returns the original answer instead of a confusing rejection', async () => {
      const id = await submitRequest(app, requester);
      const key = nextKey();

      const first = await postDecision(reviewer, id, key).expect(200);
      const retry = await postDecision(reviewer, id, key).expect(200);

      expect(retry.headers['idempotency-replayed']).toBe('true');
      expect(retry.body.data.status).toBe(RequestStatus.APPROVED);
      expect(retry.body.data.version).toBe(first.body.data.version);
    });

    // Both mechanisms are needed, and they answer different failures. A
    // genuine second decision carries a new key and must still be refused.
    it('still refuses a real second decision sent with a new key', async () => {
      const id = await submitRequest(app, requester);

      await postDecision(reviewer, id, nextKey()).expect(200);
      const second = await postDecision(reviewer, id, nextKey()).expect(422);

      expect(errorCode(second.body)).toBe(ErrorCode.REQUEST_INVALID_TRANSITION);
    });

    it('records only one decision however many times it is retried', async () => {
      const id = await submitRequest(app, requester);
      const key = nextKey();

      await postDecision(reviewer, id, key).expect(200);
      await postDecision(reviewer, id, key).expect(200);
      await postDecision(reviewer, id, key).expect(200);

      const rows = await dataSource.query<{ count: string }[]>(
        `SELECT count(*)::int AS count FROM request_activities
         WHERE request_id = $1 AND type = 'APPROVED'`,
        [id],
      );
      expect(Number(rows[0].count)).toBe(1);
    });

    /**
     * The bug this exists to prevent, and the reason path parameters are part
     * of the request fingerprint. Two decisions on two different requests are
     * the same method, the same route and the same body, differing only by the
     * id in the path. Fingerprinting the body alone replayed one request's
     * answer for the other, and the second request was never decided while its
     * caller was told it had been.
     */
    it('refuses to carry a key from one request to another', async () => {
      const first = await submitRequest(app, requester, { title: 'Request A' });
      const second = await submitRequest(app, requester, {
        title: 'Request B',
      });
      const key = nextKey();

      await postDecision(reviewer, first, key).expect(200);

      const crossed = await postDecision(reviewer, second, key).expect(409);
      expect(errorCode(crossed.body)).toBe(ErrorCode.IDEMPOTENCY_KEY_REUSED);

      // The second request must be untouched, not silently reported as decided.
      const rows = await dataSource.query<{ status: string }[]>(
        'SELECT status FROM requests WHERE id = $1',
        [second],
      );
      expect(rows[0].status).toBe(RequestStatus.SUBMITTED);
    });
  });

  describe('when a request fails', () => {
    // A key still held by an attempt that did nothing would turn a retryable
    // error into a permanent one.
    it('releases the key so a later attempt can use it', async () => {
      const id = await submitRequest(app, requester);
      await request(app.getHttpServer())
        .post(`${API}/requests/${id}/decision`)
        .set('Authorization', `Bearer ${requester.token}`)
        .set('Idempotency-Key', nextKey())
        .send({ outcome: DecisionOutcome.APPROVE })
        .expect(403);

      const rows = await dataSource.query<{ count: string }[]>(
        'SELECT count(*)::int AS count FROM idempotency_records',
      );
      expect(Number(rows[0].count)).toBe(0);
    });
  });

  describe('all at once with the same key', () => {
    /**
     * Six identical submissions sent together. One claims the key and does the
     * work. The rest either find the claim still running, and are told to
     * retry, or find it finished and are replayed. What must never happen is
     * more than one request being created.
     */
    it('creates exactly one request', async () => {
      const key = nextKey();

      const responses = await Promise.all(
        Array.from({ length: 6 }, () => postSubmit(requester, key)),
      );

      expect(await countRequests()).toBe(1);

      const created = responses.filter((response) => response.status === 201);
      expect(created.length).toBeGreaterThanOrEqual(1);

      // Everyone who got a body got the same request back.
      const ids = new Set(
        created.map(
          (response) => (response.body as { data: { id: string } }).data.id,
        ),
      );
      expect(ids.size).toBe(1);

      // Anyone refused was told the first attempt was still running, which is
      // a retryable answer, not a failure.
      for (const response of responses.filter((r) => r.status !== 201)) {
        expect(response.status).toBe(409);
        expect(errorCode(response.body)).toBe(
          ErrorCode.IDEMPOTENCY_REQUEST_IN_PROGRESS,
        );
      }
    });
  });
});
