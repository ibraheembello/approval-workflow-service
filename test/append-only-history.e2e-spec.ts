import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ACCOUNTS, Session, signIn, submitRequest } from './helpers/api-client';
import {
  TestContext,
  createTestApp,
  resetWorkflowTables,
} from './helpers/test-app';

/**
 * The append only guarantee, tested against the database rather than assumed.
 *
 * The README claims the activity history cannot be edited or deleted. That
 * claim lives in a trigger created by a migration, and an untested trigger is
 * exactly the kind of thing that quietly stops existing after a later schema
 * change. These tests attack the table directly, bypassing the application
 * entirely, because that is the threat the trigger exists to answer.
 */
describe('append only activity history (e2e)', () => {
  let context: TestContext;
  let app: INestApplication;
  let dataSource: DataSource;
  let requester: Session;
  let activityId: string;
  let requestId: string;

  beforeAll(async () => {
    context = await createTestApp();
    app = context.app;
    dataSource = context.dataSource;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await resetWorkflowTables(dataSource);

    requester = await signIn(app, ACCOUNTS.requesterFinance);
    requestId = await submitRequest(app, requester);

    const rows = await dataSource.query<{ id: string }[]>(
      'SELECT id FROM request_activities WHERE request_id = $1',
      [requestId],
    );

    activityId = rows[0].id;
  });

  it('records an entry when a request is submitted', () => {
    expect(activityId).toBeDefined();
  });

  it('refuses to update an entry', async () => {
    await expect(
      dataSource.query(
        'UPDATE request_activities SET note = $1 WHERE id = $2',
        ['tampered with', activityId],
      ),
    ).rejects.toThrow(/append only/i);
  });

  it('refuses to delete an entry', async () => {
    await expect(
      dataSource.query('DELETE FROM request_activities WHERE id = $1', [
        activityId,
      ]),
    ).rejects.toThrow(/append only/i);
  });

  // An attacker rewriting history would go for the actor or the outcome, not
  // the note, so the refusal must not depend on which column is touched.
  it.each([
    ['the actor', 'actor_id = gen_random_uuid()'],
    ['the outcome', "type = 'APPROVED'"],
    ['the recorded transition', "to_status = 'APPROVED'"],
    ['the timestamp', 'created_at = now()'],
  ])('refuses to change %s', async (_label, assignment) => {
    await expect(
      dataSource.query(
        `UPDATE request_activities SET ${assignment} WHERE id = $1`,
        [activityId],
      ),
    ).rejects.toThrow(/append only/i);
  });

  it('refuses a blanket update across every row', async () => {
    await expect(
      dataSource.query("UPDATE request_activities SET note = 'all rewritten'"),
    ).rejects.toThrow(/append only/i);
  });

  it('refuses a blanket delete', async () => {
    await expect(
      dataSource.query('DELETE FROM request_activities'),
    ).rejects.toThrow(/append only/i);
  });

  it('leaves the entry intact after every refused attempt', async () => {
    const rows = await dataSource.query<
      { note: string | null; type: string }[]
    >('SELECT note, type FROM request_activities WHERE id = $1', [activityId]);

    expect(rows).toHaveLength(1);
    expect(rows[0].type).toBe('SUBMITTED');
    expect(rows[0].note).toBeNull();
  });

  it('still allows new entries to be appended', async () => {
    const before = await countActivities(dataSource, requestId);

    await dataSource.query(
      `INSERT INTO request_activities (request_id, actor_id, type, note)
       VALUES ($1, $2, 'COMMENTED', 'appended directly')`,
      [requestId, requester.userId],
    );

    expect(await countActivities(dataSource, requestId)).toBe(before + 1);
  });

  // The trigger is created by a migration. If a later change dropped it,
  // every test above would still pass by accident, because a table with no
  // trigger simply allows the writes. This checks the trigger itself is there.
  it('has the trigger installed on the table', async () => {
    const triggers = await dataSource.query<{ tgname: string }[]>(
      `SELECT tgname FROM pg_trigger
       WHERE tgrelid = 'request_activities'::regclass AND NOT tgisinternal`,
    );

    expect(triggers.map((row) => row.tgname)).toContain(
      'trg_request_activities_append_only',
    );
  });
});

async function countActivities(
  dataSource: DataSource,
  requestId: string,
): Promise<number> {
  const rows = await dataSource.query<{ count: string }[]>(
    'SELECT count(*)::int AS count FROM request_activities WHERE request_id = $1',
    [requestId],
  );

  return Number(rows[0].count);
}
