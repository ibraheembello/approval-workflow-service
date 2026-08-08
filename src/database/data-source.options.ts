import { join } from 'node:path';
import { DataSourceOptions } from 'typeorm';
import { DatabaseConfig } from '../config/configuration';

/**
 * Builds the TypeORM connection options.
 *
 * Shared by the running application and by the TypeORM CLI used for
 * migrations, so both always agree about which database they are pointed at
 * and which migrations exist.
 */
export function buildDataSourceOptions(
  database: DatabaseConfig,
): DataSourceOptions {
  return {
    type: 'postgres',
    host: database.host,
    port: database.port,
    username: database.username,
    password: database.password,
    database: database.name,
    ssl: database.ssl ? { rejectUnauthorized: false } : false,
    logging: database.logging,

    // Schema changes only ever happen through a reviewed migration. Automatic
    // synchronisation would silently drop the append only trigger and the
    // indexes that the migrations create.
    synchronize: false,
    migrationsRun: false,

    entities: [
      join(__dirname, '..', 'modules', '**', 'entities', '*.entity.{ts,js}'),
    ],
    migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
  };
}
