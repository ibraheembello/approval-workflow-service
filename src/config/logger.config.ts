import { randomUUID } from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Params } from 'nestjs-pino';
import { AppConfig } from './configuration';

/**
 * Structured logging setup.
 *
 * Every log line carries a `reqId`. That same value is returned to the client
 * in the response body and in the `x-request-id` header, so a user can quote
 * one id and an operator can find every line the request produced.
 *
 * If a caller supplies `x-request-id` we keep it, which preserves the trace
 * when the service sits behind a gateway that already assigns one.
 */
export function buildLoggerOptions(app: AppConfig): Params {
  return {
    pinoHttp: {
      level: app.logLevel,

      genReqId: (req: IncomingMessage, res: ServerResponse): string => {
        const supplied = req.headers['x-request-id'];
        const id =
          typeof supplied === 'string' && supplied.trim().length > 0
            ? supplied.trim()
            : randomUUID();

        res.setHeader('x-request-id', id);
        return id;
      },

      // Credentials must never reach the log files.
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'res.headers["set-cookie"]',
        ],
        remove: true,
      },

      // Health checks are polled continuously by orchestrators. Logging them
      // buries the lines an operator actually needs.
      autoLogging: {
        ignore: (req: IncomingMessage): boolean => req.url === '/health',
      },

      // Human readable locally, newline delimited JSON in production so a log
      // shipper can parse it.
      transport: app.isProduction
        ? undefined
        : {
            target: 'pino-pretty',
            options: {
              singleLine: true,
              colorize: true,
              translateTime: 'SYS:HH:MM:ss.l',
              ignore: 'pid,hostname',
            },
          },
    },
  };
}
