import 'reflect-metadata';
import { config as loadDotenv } from 'dotenv';
import { loadConfiguration } from '../../config/configuration';
import { AppDataSource } from '../data-source';
import { SEED_USERS, seedUsers } from './seed-users';

/**
 * Populates a development database with the accounts used to try the API and
 * to run the walkthrough in the README.
 *
 * Run with: pnpm seed
 */
async function run(): Promise<void> {
  // quiet, because dotenv otherwise prints promotional tips into the
  // output of every command that loads configuration.
  loadDotenv({ quiet: true });

  const { app, seed } = loadConfiguration();

  // Every account here shares one well known password. That is fine for
  // development and unacceptable anywhere else, so the script refuses rather
  // than trusting whoever runs it to notice.
  if (app.isProduction) {
    throw new Error(
      'Refusing to seed: NODE_ENV is production. These accounts use a shared, publicly documented password.',
    );
  }

  await AppDataSource.initialize();

  try {
    const { created, skipped } = await seedUsers(AppDataSource, seed.password);

    process.stdout.write(
      `\nSeeded ${created.length} account(s), skipped ${skipped.length} that already existed.\n\n`,
    );

    if (created.length > 0) {
      process.stdout.write(
        `All accounts share the password: ${seed.password}\n\n`,
      );

      for (const definition of SEED_USERS) {
        if (!created.includes(definition.email)) {
          continue;
        }

        const state = definition.is_active ? 'active' : 'INACTIVE';
        process.stdout.write(
          `  ${definition.email.padEnd(34)} ${definition.role.padEnd(10)} ${definition.department.padEnd(14)} ${state}\n` +
            `      ${definition.note}\n`,
        );
      }

      process.stdout.write('\n');
    }
  } finally {
    // Always closed, so a failure part way through does not leave the process
    // hanging on an open pool.
    await AppDataSource.destroy();
  }
}

run().catch((error: unknown) => {
  process.stderr.write(
    `\nSeeding failed: ${error instanceof Error ? error.message : String(error)}\n\n`,
  );
  process.exitCode = 1;
});
