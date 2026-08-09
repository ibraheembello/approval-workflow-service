import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { Department } from '../../src/common/enums/department.enum';
import { DecisionOutcome } from '../../src/modules/requests/enums/decision-outcome.enum';

export const API = '/api/v1';

/** The password every seeded account shares. */
export const SEED_PASSWORD = 'ChangeMe123!';

/** The seeded accounts, by the role each one exists to demonstrate. */
export const ACCOUNTS = {
  requesterFinance: 'grace.requester@example.com',
  requesterTechnology: 'tunde.requester@example.com',
  reviewerFinance: 'amina.reviewer@example.com',
  reviewerTechnology: 'peter.reviewer@example.com',
  admin: 'sade.admin@example.com',
  inactiveReviewer: 'inactive.reviewer@example.com',
} as const;

export interface Session {
  token: string;
  userId: string;
}

/** Signs in and returns the token plus the user's id. */
export async function signIn(
  app: INestApplication,
  email: string,
  password: string = SEED_PASSWORD,
): Promise<Session> {
  const response = await request(app.getHttpServer())
    .post(`${API}/auth/login`)
    .send({ email, password })
    .expect(200);

  const body = response.body as {
    data: { accessToken: string; user: { id: string } };
  };

  return { token: body.data.accessToken, userId: body.data.user.id };
}

export interface SubmitOptions {
  title?: string;
  description?: string;
  department?: Department;
  amount?: number;
}

/** Submits a request and returns its id. */
export async function submitRequest(
  app: INestApplication,
  session: Session,
  options: SubmitOptions = {},
): Promise<string> {
  const response = await request(app.getHttpServer())
    .post(`${API}/requests`)
    .set('Authorization', `Bearer ${session.token}`)
    .send({
      title: options.title ?? 'Monitoring subscription for the payments team',
      description:
        options.description ??
        'Annual subscription covering alerting and uptime checks.',
      department: options.department ?? Department.FINANCE,
      ...(options.amount === undefined ? {} : { amount: options.amount }),
    })
    .expect(201);

  return (response.body as { data: { id: string } }).data.id;
}

/** Sends a decision. The caller asserts the status it expects. */
export function decide(
  app: INestApplication,
  session: Session,
  requestId: string,
  outcome: DecisionOutcome,
  note?: string,
): request.Test {
  return request(app.getHttpServer())
    .post(`${API}/requests/${requestId}/decision`)
    .set('Authorization', `Bearer ${session.token}`)
    .send({ outcome, ...(note === undefined ? {} : { note }) });
}

/** The machine readable code from an error response. */
export function errorCode(body: unknown): string {
  return (body as { code: string }).code;
}

/** The activity types recorded against a request, oldest first. */
export function activityTypes(body: unknown): string[] {
  const detail = body as { data: { activities: { type: string }[] } };
  return detail.data.activities.map((activity) => activity.type);
}
