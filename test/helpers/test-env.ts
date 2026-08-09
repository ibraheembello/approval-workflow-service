import { config as loadDotenv } from 'dotenv';

/**
 * Points the application at the test database.
 *
 * The service only ever reads DATABASE_*, so the test settings are copied over
 * those names before anything reads the configuration. Doing it here rather
 * than in each test file means there is exactly one place that decides which
 * database the suite talks to, and no chance of a run pointing at development
 * data by accident.
 */
export function applyTestEnvironment(): void {
  // quiet, because dotenv otherwise prints promotional tips into the
  // output of every command that loads configuration.
  loadDotenv({ quiet: true });

  process.env.NODE_ENV = 'test';

  // Only failures. Otherwise every request logs and the test output becomes
  // unreadable.
  process.env.LOG_LEVEL = 'fatal';

  process.env.DATABASE_HOST = requireEnv('TEST_DATABASE_HOST');
  process.env.DATABASE_PORT = requireEnv('TEST_DATABASE_PORT');
  process.env.DATABASE_USER = requireEnv('TEST_DATABASE_USER');
  process.env.DATABASE_PASSWORD = requireEnv('TEST_DATABASE_PASSWORD');
  process.env.DATABASE_NAME = requireEnv('TEST_DATABASE_NAME');
  process.env.DATABASE_SSL = 'false';
  process.env.DATABASE_LOGGING = 'false';

  process.env.JWT_SECRET =
    process.env.JWT_SECRET ?? 'integration-test-signing-secret-not-a-real-one';

  // Off for the suite as a whole. Hundreds of calls in a few seconds would
  // otherwise be throttled, and every failure would look like a broken
  // endpoint rather than a hit limit. The suite that tests rate limiting
  // switches it back on for its own application.
  process.env.THROTTLE_ENABLED = 'false';
}

/**
 * Reads a required test setting.
 *
 * Fails loudly rather than falling back to a default. A silent default here
 * could point the suite at the development database, and the first thing it
 * does is truncate tables.
 */
function requireEnv(name: string): string {
  const value = process.env[name];

  if (value === undefined || value.trim().length === 0) {
    throw new Error(
      `${name} is not set. Copy .env.example to .env, then start the test database with: docker compose up -d postgres-test`,
    );
  }

  return value;
}
