import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap';
import { AppConfig } from '../../src/config/configuration';

export interface TestContext {
  app: INestApplication;
  dataSource: DataSource;
}

export interface TestAppOptions {
  /**
   * Leave rate limiting switched on.
   *
   * Off by default, because a suite making a few hundred calls would otherwise
   * spend most of its time being throttled, and a failure would look like a
   * broken endpoint rather than a hit limit. The rate limits have their own
   * suite where they are the thing under test.
   */
  withRateLimiting?: boolean;
}

/**
 * Builds an application configured exactly like the running service.
 *
 * It goes through the same configureApp used by main.ts, so the validation
 * pipe, the route prefix, the security headers and the global guards are all
 * the real ones. A test harness that assembled its own app would pass while
 * the deployed service rejected the same request.
 */
export async function createTestApp(
  options: TestAppOptions = {},
): Promise<TestContext> {
  // Configuration is read when the module is built, so the switch has to be
  // set before compiling rather than overridden afterwards.
  const previous = process.env.THROTTLE_ENABLED;
  process.env.THROTTLE_ENABLED =
    options.withRateLimiting === true ? 'true' : 'false';

  let moduleRef;
  try {
    moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
  } finally {
    // Restored so one suite asking for rate limiting cannot leave it on for
    // the next application built in the same process.
    process.env.THROTTLE_ENABLED = previous;
  }
  const app = moduleRef.createNestApplication();

  configureApp(app, app.get(ConfigService).getOrThrow<AppConfig>('app'));

  await app.init();

  return { app, dataSource: app.get(DataSource) };
}

/**
 * Clears everything the workflow writes, leaving the seeded accounts.
 *
 * TRUNCATE rather than DELETE, because the append only trigger refuses DELETE
 * on the activity table. That is the trigger doing its job: the same rule that
 * stops history being rewritten in production also stops a test tidying up
 * with a delete. TRUNCATE is a table level operation the application role would
 * not hold in a real deployment, which is noted in the README.
 */
export async function resetWorkflowTables(
  dataSource: DataSource,
): Promise<void> {
  await dataSource.query(
    'TRUNCATE TABLE "request_activities", "requests", "idempotency_records" RESTART IDENTITY CASCADE',
  );
}
