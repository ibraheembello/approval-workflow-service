import { DataSource } from 'typeorm';
import { loadConfiguration } from '../src/config/configuration';
import { buildDataSourceOptions } from '../src/database/data-source.options';
import { seedUsers } from '../src/database/seeds/seed-users';
import { applyTestEnvironment } from './helpers/test-env';

/**
 * Prepares the test database once, before any suite runs.
 *
 * Migrations are applied rather than the schema being generated from the
 * entities. That is deliberate: the append only trigger, the check constraints
 * and the indexes exist only in the migrations, and generating the schema
 * would quietly test a database that has none of the guarantees the real one
 * has.
 *
 * The test database runs in memory and is discarded with its container, so it
 * starts empty on every fresh run and the migrations always apply cleanly.
 */
export default async function globalSetup(): Promise<void> {
  applyTestEnvironment();

  const { database, seed } = loadConfiguration();
  const dataSource = new DataSource(buildDataSourceOptions(database));

  try {
    await dataSource.initialize();
  } catch (error) {
    throw new Error(
      `Could not reach the test database at ${database.host}:${database.port}. Start it with: docker compose up -d postgres-test\n\n${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }

  try {
    await dataSource.runMigrations();

    // Seeded once. Suites truncate the workflow tables between tests but leave
    // the accounts alone, because re-hashing passwords for every test would
    // dominate the run time and prove nothing.
    await seedUsers(dataSource, seed.password);
  } finally {
    await dataSource.destroy();
  }
}
