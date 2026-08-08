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

  // A short secret is a guessable secret. Refusing to start is better than
  // running with tokens anyone can forge, so there is no default here: an
  // operator has to supply one.
  JWT_SECRET: z
    .string()
    .min(32, 'must be at least 32 characters so it cannot be guessed'),
  // A bare number of seconds, or a number with a unit: 30s, 15m, 1h, 7d.
  // Validated here so a typo like "1 hour" is caught at startup rather than
  // producing tokens with a surprising lifetime.
  JWT_EXPIRES_IN: z
    .string()
    .regex(
      /^\d+(ms|s|m|h|d|w|y)?$/,
      'must be a number optionally followed by ms, s, m, h, d, w or y (for example 15m or 1h)',
    )
    .default('1h'),

  // Used only by the seed script, which refuses to run in production.
  SEED_PASSWORD: z.string().min(8).default('ChangeMe123!'),

  // How long a retried request can still be answered from the stored
  // response. Beyond this, a repeat is treated as a new request, which it
  // effectively is.
  IDEMPOTENCY_RETENTION_HOURS: z.coerce.number().int().positive().default(24),

  // Only the literal string "false" turns rate limiting off, so it cannot be
  // disabled by an empty or misspelt value.
  THROTTLE_ENABLED: z
    .string()
    .default('true')
    .transform((value) => value.trim().toLowerCase() !== 'false'),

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
