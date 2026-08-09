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
  activityTypes,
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
 * The workflow end to end, against a real database.
 *
 * Covers the four cases the brief names by name: successful decisions,
 * invalid transitions, repeated requests and unauthorised actions.
 */
describe('request workflow (e2e)', () => {
  let context: TestContext;
  let app: INestApplication;
  let dataSource: DataSource;

  let graceFinance: Session;
  let tundeTechnology: Session;
  let aminaFinance: Session;
  let peterTechnology: Session;
  let sadeAdmin: Session;

  beforeAll(async () => {
    context = await createTestApp();
    app = context.app;
    dataSource = context.dataSource;

    graceFinance = await signIn(app, ACCOUNTS.requesterFinance);
    tundeTechnology = await signIn(app, ACCOUNTS.requesterTechnology);
    aminaFinance = await signIn(app, ACCOUNTS.reviewerFinance);
    peterTechnology = await signIn(app, ACCOUNTS.reviewerTechnology);
    sadeAdmin = await signIn(app, ACCOUNTS.admin);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetWorkflowTables(dataSource);
  });

  const get = (session: Session, path: string): request.Test =>
    request(app.getHttpServer())
      .get(`${API}${path}`)
      .set('Authorization', `Bearer ${session.token}`);

  describe('the complete lifecycle', () => {
    it('runs submit, return, correct, resubmit, approve and comment', async () => {
      const id = await submitRequest(app, graceFinance, { amount: 4500.5 });

      // Open for review, with the first history entry already written.
      const submitted = await get(aminaFinance, `/requests/${id}`).expect(200);
      expect(submitted.body.data.status).toBe(RequestStatus.SUBMITTED);
      expect(submitted.body.data.version).toBe(1);
      expect(submitted.body.data.decidedAt).toBeNull();
      expect(activityTypes(submitted.body)).toEqual(['SUBMITTED']);

      // Returned for correction, which is not a final state.
      const returned = await decide(
        app,
        aminaFinance,
        id,
        DecisionOutcome.RETURN,
        'Costs exceed the quarterly budget. Reduce the scope.',
      ).expect(200);
      expect(returned.body.data.status).toBe(RequestStatus.RETURNED);
      expect(returned.body.data.decidedAt).toBeNull();
      expect(returned.body.data.version).toBe(2);

      // Corrected and put back into review by its owner.
      const resubmitted = await request(app.getHttpServer())
        .post(`${API}/requests/${id}/resubmission`)
        .set('Authorization', `Bearer ${graceFinance.token}`)
        .send({
          title: 'Reduced monitoring subscription',
          amount: 3200,
          note: 'Cut to two environments.',
        })
        .expect(200);
      expect(resubmitted.body.data.status).toBe(RequestStatus.SUBMITTED);
      expect(resubmitted.body.data.title).toBe(
        'Reduced monitoring subscription',
      );
      expect(resubmitted.body.data.amount).toBe(3200);

      // Approved, which is final and stamps the decision time.
      const approved = await decide(
        app,
        aminaFinance,
        id,
        DecisionOutcome.APPROVE,
      ).expect(200);
      expect(approved.body.data.status).toBe(RequestStatus.APPROVED);
      expect(approved.body.data.decidedAt).not.toBeNull();

      // A comment after the decision is allowed and changes nothing.
      const commented = await request(app.getHttpServer())
        .post(`${API}/requests/${id}/comments`)
        .set('Authorization', `Bearer ${graceFinance.token}`)
        .send({ note: 'Invoice received, thank you.' })
        .expect(201);
      expect(commented.body.data.status).toBe(RequestStatus.APPROVED);

      // Reading the history top to bottom replays exactly what happened.
      expect(activityTypes(commented.body)).toEqual([
        'SUBMITTED',
        'RETURNED',
        'RESUBMITTED',
        'APPROVED',
        'COMMENTED',
      ]);
    });

    it('records who did what, and the states either side', async () => {
      const id = await submitRequest(app, graceFinance);
      await decide(app, aminaFinance, id, DecisionOutcome.APPROVE).expect(200);

      const detail = await get(aminaFinance, `/requests/${id}`).expect(200);
      const [submitted, approved] = detail.body.data.activities as {
        type: string;
        actor: { id: string; fullName: string };
        fromStatus: string | null;
        toStatus: string | null;
      }[];

      expect(submitted.actor.id).toBe(graceFinance.userId);
      expect(submitted.fromStatus).toBeNull();
      expect(submitted.toStatus).toBe(RequestStatus.SUBMITTED);

      expect(approved.actor.id).toBe(aminaFinance.userId);
      expect(approved.actor.fullName).toBe('Amina Yusuf');
      expect(approved.fromStatus).toBe(RequestStatus.SUBMITTED);
      expect(approved.toStatus).toBe(RequestStatus.APPROVED);
    });

    it('rejects a request with a reason', async () => {
      const id = await submitRequest(app, graceFinance);

      const rejected = await decide(
        app,
        aminaFinance,
        id,
        DecisionOutcome.REJECT,
        'Not budgeted for this year.',
      ).expect(200);

      expect(rejected.body.data.status).toBe(RequestStatus.REJECTED);
      expect(rejected.body.data.decidedAt).not.toBeNull();
    });
  });

  describe('unauthorised actions', () => {
    it('refuses any request without a token', async () => {
      await request(app.getHttpServer()).get(`${API}/requests`).expect(401);
    });

    it('refuses a forged token', async () => {
      const response = await request(app.getHttpServer())
        .get(`${API}/requests`)
        .set('Authorization', 'Bearer not.a.real.token')
        .expect(401);

      expect(errorCode(response.body)).toBe(ErrorCode.AUTH_TOKEN_INVALID);
    });

    it('refuses a deactivated account at sign in', async () => {
      const response = await request(app.getHttpServer())
        .post(`${API}/auth/login`)
        .send({
          email: ACCOUNTS.inactiveReviewer,
          password: 'ChangeMe123!',
        })
        .expect(403);

      expect(errorCode(response.body)).toBe(ErrorCode.AUTH_ACCOUNT_INACTIVE);
    });

    // Reported as missing rather than forbidden, so the response cannot be
    // used to confirm which request ids are real.
    it('hides another department’s request from a reviewer', async () => {
      const id = await submitRequest(app, graceFinance);

      const response = await get(peterTechnology, `/requests/${id}`).expect(
        404,
      );
      expect(errorCode(response.body)).toBe(ErrorCode.REQUEST_NOT_FOUND);
    });

    it('hides another requester’s request', async () => {
      const id = await submitRequest(app, graceFinance);

      await get(tundeTechnology, `/requests/${id}`).expect(404);
    });

    it('refuses a requester trying to decide', async () => {
      const id = await submitRequest(app, graceFinance);

      const response = await decide(
        app,
        tundeTechnology,
        id,
        DecisionOutcome.APPROVE,
      ).expect(403);

      expect(errorCode(response.body)).toBe(ErrorCode.AUTH_INSUFFICIENT_ROLE);
    });

    it('refuses a reviewer deciding outside their department', async () => {
      const id = await submitRequest(app, graceFinance);

      await decide(app, peterTechnology, id, DecisionOutcome.APPROVE).expect(
        404,
      );
    });

    it('refuses a reviewer deciding their own request', async () => {
      const id = await submitRequest(app, aminaFinance);

      const response = await decide(
        app,
        aminaFinance,
        id,
        DecisionOutcome.APPROVE,
      ).expect(403);

      expect(errorCode(response.body)).toBe(ErrorCode.REQUEST_SELF_DECISION);
    });

    // The rule that stops the whole thing being theatre.
    it('refuses an admin deciding their own request', async () => {
      const id = await submitRequest(app, sadeAdmin);

      const response = await decide(
        app,
        sadeAdmin,
        id,
        DecisionOutcome.APPROVE,
      ).expect(403);

      expect(errorCode(response.body)).toBe(ErrorCode.REQUEST_SELF_DECISION);
    });

    it('lets an admin decide any department’s request', async () => {
      const id = await submitRequest(app, graceFinance);

      await decide(app, sadeAdmin, id, DecisionOutcome.APPROVE).expect(200);
    });

    it('refuses anyone but the requester from resubmitting', async () => {
      const id = await submitRequest(app, graceFinance);
      await decide(
        app,
        aminaFinance,
        id,
        DecisionOutcome.RETURN,
        'Please revise the scope.',
      ).expect(200);

      for (const session of [aminaFinance, sadeAdmin]) {
        const response = await request(app.getHttpServer())
          .post(`${API}/requests/${id}/resubmission`)
          .set('Authorization', `Bearer ${session.token}`)
          .send({})
          .expect(403);

        expect(errorCode(response.body)).toBe(ErrorCode.REQUEST_NOT_OWNER);
      }
    });
  });

  describe('invalid transitions', () => {
    it('refuses a second decision on an approved request', async () => {
      const id = await submitRequest(app, graceFinance);
      await decide(app, aminaFinance, id, DecisionOutcome.APPROVE).expect(200);

      const response = await decide(
        app,
        aminaFinance,
        id,
        DecisionOutcome.REJECT,
        'Changed my mind.',
      ).expect(422);

      expect(errorCode(response.body)).toBe(
        ErrorCode.REQUEST_INVALID_TRANSITION,
      );
      // The message says what is possible now, because the usual cause is a
      // client acting on a stale view.
      expect(response.body.message).toContain('APPROVED');
    });

    it('refuses a decision on a returned request until it is resubmitted', async () => {
      const id = await submitRequest(app, graceFinance);
      await decide(
        app,
        aminaFinance,
        id,
        DecisionOutcome.RETURN,
        'Needs more detail.',
      ).expect(200);

      await decide(app, aminaFinance, id, DecisionOutcome.APPROVE).expect(422);
    });

    it('refuses resubmitting a request that was never returned', async () => {
      const id = await submitRequest(app, graceFinance);

      await request(app.getHttpServer())
        .post(`${API}/requests/${id}/resubmission`)
        .set('Authorization', `Bearer ${graceFinance.token}`)
        .send({})
        .expect(422);
    });

    it('refuses resubmitting an approved request', async () => {
      const id = await submitRequest(app, graceFinance);
      await decide(app, aminaFinance, id, DecisionOutcome.APPROVE).expect(200);

      await request(app.getHttpServer())
        .post(`${API}/requests/${id}/resubmission`)
        .set('Authorization', `Bearer ${graceFinance.token}`)
        .send({})
        .expect(422);
    });

    it('leaves nothing behind when a transition is refused', async () => {
      const id = await submitRequest(app, graceFinance);
      await decide(app, aminaFinance, id, DecisionOutcome.APPROVE).expect(200);
      await decide(
        app,
        aminaFinance,
        id,
        DecisionOutcome.REJECT,
        'Rejecting after the fact.',
      ).expect(422);

      const detail = await get(aminaFinance, `/requests/${id}`).expect(200);
      expect(activityTypes(detail.body)).toEqual(['SUBMITTED', 'APPROVED']);
      expect(detail.body.data.status).toBe(RequestStatus.APPROVED);
    });
  });

  describe('validation', () => {
    it('requires a reason when rejecting', async () => {
      const id = await submitRequest(app, graceFinance);

      const response = await decide(
        app,
        aminaFinance,
        id,
        DecisionOutcome.REJECT,
      ).expect(400);

      expect(errorCode(response.body)).toBe(ErrorCode.VALIDATION_FAILED);
    });

    it('requires a reason when returning', async () => {
      const id = await submitRequest(app, graceFinance);

      await decide(app, aminaFinance, id, DecisionOutcome.RETURN).expect(400);
    });

    // Someone told yes is not owed an explanation.
    it('does not require a reason when approving', async () => {
      const id = await submitRequest(app, graceFinance);

      await decide(app, aminaFinance, id, DecisionOutcome.APPROVE).expect(200);
    });

    it('rejects an unknown field rather than ignoring it', async () => {
      const response = await request(app.getHttpServer())
        .post(`${API}/requests`)
        .set('Authorization', `Bearer ${graceFinance.token}`)
        .send({
          title: 'A request with an extra field',
          description: 'The extra field must be refused, not dropped.',
          department: Department.FINANCE,
          status: RequestStatus.APPROVED,
        })
        .expect(400);

      expect(response.body.details).toContain(
        'property status should not exist',
      );
    });

    it.each([
      ['a title that is too short', { title: 'ab' }],
      ['a description that is too short', { description: 'short' }],
      ['an unknown department', { department: 'MARKETING' }],
      ['a negative amount', { amount: -1 }],
      ['an amount with too many decimals', { amount: 1.239 }],
      ['an amount that is not a number', { amount: 'free' }],
    ])('refuses %s', async (_label, override) => {
      await request(app.getHttpServer())
        .post(`${API}/requests`)
        .set('Authorization', `Bearer ${graceFinance.token}`)
        .send({
          title: 'A perfectly valid title',
          description: 'A perfectly valid description of the request.',
          department: Department.FINANCE,
          ...override,
        })
        .expect(400);
    });

    it('rejects a path id that is not a uuid', async () => {
      await get(graceFinance, '/requests/not-a-uuid').expect(400);
    });

    it('reports a well formed id that matches nothing as not found', async () => {
      await get(
        graceFinance,
        '/requests/3f1c8d2e-4b5a-4c6d-8e9f-0a1b2c3d4e5f',
      ).expect(404);
    });
  });

  describe('listing and visibility', () => {
    beforeEach(async () => {
      await submitRequest(app, graceFinance, { title: 'Finance request one' });
      await submitRequest(app, graceFinance, { title: 'Finance request two' });
      await submitRequest(app, tundeTechnology, {
        title: 'Technology request one',
        department: Department.TECHNOLOGY,
      });
    });

    it('shows a requester only their own', async () => {
      const response = await get(graceFinance, '/requests').expect(200);

      expect(response.body.meta.total).toBe(2);
      expect(response.body.data).toHaveLength(2);
    });

    it('shows a reviewer their department', async () => {
      const response = await get(aminaFinance, '/requests').expect(200);

      expect(response.body.meta.total).toBe(2);
    });

    it('shows an admin everything', async () => {
      const response = await get(sadeAdmin, '/requests').expect(200);

      expect(response.body.meta.total).toBe(3);
    });

    // The filter narrows what the caller can already see. It cannot widen it.
    it('does not let a department filter reveal other departments', async () => {
      const response = await get(
        graceFinance,
        `/requests?department=${Department.TECHNOLOGY}`,
      ).expect(200);

      expect(response.body.meta.total).toBe(0);
      expect(response.body.data).toEqual([]);
    });

    it('filters by status', async () => {
      const all = await get(sadeAdmin, '/requests').expect(200);
      const first = (all.body.data as { id: string }[])[0];
      await decide(app, sadeAdmin, first.id, DecisionOutcome.APPROVE).expect(
        200,
      );

      const approved = await get(
        sadeAdmin,
        `/requests?status=${RequestStatus.APPROVED}`,
      ).expect(200);

      expect(approved.body.meta.total).toBe(1);
    });

    it('paginates, reporting the true total', async () => {
      const page = await get(sadeAdmin, '/requests?page=1&limit=2').expect(200);

      expect(page.body.data).toHaveLength(2);
      expect(page.body.meta).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
    });

    it('returns no rows past the last page', async () => {
      const page = await get(sadeAdmin, '/requests?page=99&limit=2').expect(
        200,
      );

      expect(page.body.data).toEqual([]);
      expect(page.body.meta.total).toBe(3);
    });

    // Silently returning 100 rows to a client that asked for 10,000 leaves it
    // believing it has everything.
    it('refuses a page size above the maximum rather than reducing it', async () => {
      await get(graceFinance, '/requests?limit=1000').expect(400);
    });

    it.each([
      ['a page below one', '?page=0'],
      ['a negative limit', '?limit=-5'],
      ['a non numeric page', '?page=abc'],
      ['an unknown status', '?status=ARCHIVED'],
      ['an unknown query parameter', '?nonsense=1'],
    ])('refuses %s', async (_label, query) => {
      await get(graceFinance, `/requests${query}`).expect(400);
    });

    it('carries no activity history in the list payload', async () => {
      const response = await get(graceFinance, '/requests').expect(200);

      for (const row of response.body.data as Record<string, unknown>[]) {
        expect(row).not.toHaveProperty('activities');
        expect(row).not.toHaveProperty('description');
      }
    });
  });

  describe('the response contract', () => {
    it('wraps every success the same way, with a correlation id', async () => {
      const response = await get(graceFinance, '/requests').expect(200);

      expect(response.body).toMatchObject({
        success: true,
        statusCode: 200,
        message: expect.any(String) as unknown,
      });
      expect(response.body.requestId).toEqual(expect.any(String));
      expect(response.headers['x-request-id']).toBeDefined();
    });

    it('wraps every failure the same way, with a code and a correlation id', async () => {
      const response = await get(graceFinance, '/requests/not-a-uuid').expect(
        400,
      );

      expect(response.body).toMatchObject({
        success: false,
        statusCode: 400,
        code: expect.any(String) as unknown,
        message: expect.any(String) as unknown,
        path: expect.any(String) as unknown,
      });
      expect(response.body.requestId).toEqual(expect.any(String));
    });

    // An operator takes the id from a user's error report and finds the exact
    // request in the logs.
    it('preserves a correlation id supplied by the caller', async () => {
      const response = await get(graceFinance, '/requests')
        .set('x-request-id', 'trace-from-the-gateway')
        .expect(200);

      expect(response.body.requestId).toBe('trace-from-the-gateway');
      expect(response.headers['x-request-id']).toBe('trace-from-the-gateway');
    });

    it('never returns a password hash', async () => {
      const id = await submitRequest(app, graceFinance);
      const detail = await get(aminaFinance, `/requests/${id}`).expect(200);

      expect(JSON.stringify(detail.body)).not.toContain('scrypt');
      expect(JSON.stringify(detail.body)).not.toContain('password');
    });

    it('sets the security headers', async () => {
      const response = await get(graceFinance, '/requests').expect(200);

      expect(response.headers['x-content-type-options']).toBe('nosniff');
      expect(response.headers['strict-transport-security']).toBeDefined();
    });
  });

  describe('health', () => {
    it('is reachable without a token', async () => {
      const response = await request(app.getHttpServer())
        .get('/health')
        .expect(200);

      expect(response.body.data).toMatchObject({
        status: 'ok',
        database: 'up',
      });
    });
  });
});
