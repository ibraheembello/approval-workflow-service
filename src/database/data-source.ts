import 'reflect-metadata';
import { config as loadDotenv } from 'dotenv';
import { DataSource } from 'typeorm';
import { loadConfiguration } from '../config/configuration';
import { buildDataSourceOptions } from './data-source.options';

/**
 * Entry point for the TypeORM CLI, used by the `migration:*` scripts.
 *
 * The CLI runs outside the Nest application, so it loads `.env` itself before
 * reusing exactly the same configuration and connection options the running
 * service uses.
 */
// quiet, because dotenv otherwise prints promotional tips into the output of
// every command that loads configuration.
loadDotenv({ quiet: true });

const { database } = loadConfiguration();

/**
 * Exactly one DataSource is exported from this file. The TypeORM CLI inspects
 * every export and refuses to run when it finds more than one, so a convenience
 * default export alongside this named one would break every migration command.
 */
export const AppDataSource = new DataSource(buildDataSourceOptions(database));
