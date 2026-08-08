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
loadDotenv();

const { database } = loadConfiguration();

export const AppDataSource = new DataSource(buildDataSourceOptions(database));

export default AppDataSource;
