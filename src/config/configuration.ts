import { validateEnv } from './env.schema';

/**
 * The single place in the codebase that reads `process.env`. Everything else
 * takes configuration from `ConfigService`, which keeps the environment
 * contract in one file and makes the settings trivially stubbable in tests.
 */

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  apiPrefix: string;
  logLevel: 'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace';
  corsOrigins: string[];
}

export interface DatabaseConfig {
  host: string;
  port: number;
  username: string;
  password: string;
  name: string;
  ssl: boolean;
  logging: boolean;
}

export interface ThrottleConfig {
  enabled: boolean;
  ttlMs: number;
  limit: number;
}

export interface JwtConfig {
  secret: string;
  expiresIn: string;
}

export interface IdempotencyConfig {
  retentionHours: number;
}

export interface SeedConfig {
  password: string;
}

export interface AppConfiguration {
  app: AppConfig;
  database: DatabaseConfig;
  throttle: ThrottleConfig;
  jwt: JwtConfig;
  idempotency: IdempotencyConfig;
  seed: SeedConfig;
}

export function loadConfiguration(): AppConfiguration {
  const env = validateEnv(process.env);

  return {
    app: {
      nodeEnv: env.NODE_ENV,
      isProduction: env.NODE_ENV === 'production',
      port: env.PORT,
      apiPrefix: env.API_PREFIX,
      logLevel: env.LOG_LEVEL,
      corsOrigins: env.CORS_ORIGINS,
    },
    database: {
      host: env.DATABASE_HOST,
      port: env.DATABASE_PORT,
      username: env.DATABASE_USER,
      password: env.DATABASE_PASSWORD,
      name: env.DATABASE_NAME,
      ssl: env.DATABASE_SSL,
      logging: env.DATABASE_LOGGING,
    },
    throttle: {
      enabled: env.THROTTLE_ENABLED,
      ttlMs: env.THROTTLE_TTL_MS,
      limit: env.THROTTLE_LIMIT,
    },
    jwt: {
      secret: env.JWT_SECRET,
      expiresIn: env.JWT_EXPIRES_IN,
    },
    idempotency: {
      retentionHours: env.IDEMPOTENCY_RETENTION_HOURS,
    },
    seed: {
      password: env.SEED_PASSWORD,
    },
  };
}
