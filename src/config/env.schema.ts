import { z } from 'zod';

/**
 * Shape of every environment variable the service reads, with the parsing and
 * defaulting rules applied in one place. Validation runs once at startup so a
 * misconfigured deployment fails immediately with a readable message, rather
 * than succeeding and then throwing on the first request that touches the bad
 * value.
 */

/** Only the literal string "true" turns a flag on. Anything else is off. */
const flag = z
  .string()
  .default('false')
  .transform((value) => value.trim().toLowerCase() === 'true');

/** Comma separated list, trimmed, with empty entries dropped. */
const commaSeparatedList = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0),
  );

const networkPort = z.coerce.number().int().min(1).max(65535);

export const envSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  PORT: networkPort.default(3000),
  API_PREFIX: z.string().min(1).default('api/v1'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])
    .default('info'),
  CORS_ORIGINS: commaSeparatedList,

  DATABASE_HOST: z.string().min(1),
  DATABASE_PORT: networkPort.default(5432),
  DATABASE_USER: z.string().min(1),
  DATABASE_PASSWORD: z.string().min(1),
  DATABASE_NAME: z.string().min(1),
  DATABASE_SSL: flag,
  DATABASE_LOGGING: flag,

  THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60000),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Parses and validates the raw environment. Throws with every problem listed at
 * once, so a developer fixing a broken `.env` sees the full set instead of
 * discovering them one restart at a time.
 */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);

  if (result.success) {
    return result.data;
  }

  const problems = result.error.issues
    .map((issue) => {
      const field = issue.path.join('.') || '(root)';
      return `  - ${field}: ${issue.message}`;
    })
    .join('\n');

  throw new Error(
    `Environment configuration is invalid. Fix the following and start again:\n${problems}`,
  );
}
