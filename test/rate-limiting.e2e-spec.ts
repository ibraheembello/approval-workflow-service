import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { ErrorCode } from '../src/common/enums/error-code.enum';
import { ACCOUNTS, API, SEED_PASSWORD, errorCode } from './helpers/api-client';
import { TestContext, createTestApp } from './helpers/test-app';

/**
 * Rate limiting, with the real limits switched on.
 *
 * Every other suite runs with limiting disabled, because hundreds of calls in
 * a few seconds would otherwise be throttled and each failure would look like
 * a broken endpoint. That makes this suite necessary: without it, the limits
 * would be switched off everywhere and never actually tested.
 */
describe('rate limiting (e2e)', () => {
  let context: TestContext;
  let app: INestApplication;

  beforeAll(async () => {
    context = await createTestApp({ withRateLimiting: true });
    app = context.app;
  });

  afterAll(async () => {
    await app.close();
  });

  const attemptSignIn = (password: string): request.Test =>
    request(app.getHttpServer())
      .post(`${API}/auth/login`)
      .send({ email: ACCOUNTS.requesterFinance, password });

  it('cuts off repeated sign in attempts', async () => {
    const statuses: number[] = [];

    // The route allows five per minute. The eighth attempt has to be refused
    // for the limit to mean anything.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await attemptSignIn('WrongPassword123!');
      statuses.push(response.status);
    }

    expect(statuses).toContain(429);
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThan(
      1,
    );
  });

  it('reports the limit in the standard error shape', async () => {
    let throttled: request.Response | undefined;

    for (
      let attempt = 0;
      attempt < 10 && throttled === undefined;
      attempt += 1
    ) {
      const response = await attemptSignIn('WrongPassword123!');
      if (response.status === 429) {
        throttled = response;
      }
    }

    expect(throttled).toBeDefined();

    // The stock guard leaks the library's own wording, "ThrottlerException:
    // Too Many Requests", with no machine readable code. This confirms the
    // override is in place.
    expect(errorCode(throttled?.body)).toBe(ErrorCode.RATE_LIMIT_EXCEEDED);
    expect(throttled?.body).toMatchObject({ success: false, statusCode: 429 });
    expect(String(throttled?.body.message)).not.toContain('ThrottlerException');
  });

  // A limit that also blocks the correct password would lock a legitimate user
  // out after someone else guessed at their address, so this documents that
  // the protection applies to the endpoint rather than to the account.
  it('applies to the endpoint, correct credentials included', async () => {
    let sawThrottle = false;

    for (let attempt = 0; attempt < 12 && !sawThrottle; attempt += 1) {
      const response = await attemptSignIn(SEED_PASSWORD);
      sawThrottle = response.status === 429;
    }

    expect(sawThrottle).toBe(true);
  });

  // Monitoring that stops working when the service is under load is worse than
  // no monitoring, so health opts out of limiting entirely.
  it('never throttles the health endpoint', async () => {
    const statuses: number[] = [];

    for (let attempt = 0; attempt < 30; attempt += 1) {
      const response = await request(app.getHttpServer()).get('/health');
      statuses.push(response.status);
    }

    expect(statuses.every((status) => status === 200)).toBe(true);
  });
});
