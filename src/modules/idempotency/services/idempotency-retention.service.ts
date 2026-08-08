import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { IdempotencyConfig } from '../../../config/configuration';
import { IdempotencyModelAction } from '../actions/idempotency.action';

/**
 * Deletes idempotency records once they are older than the retention window.
 *
 * Without this the table only ever grows. Nothing reads a record after the
 * window has passed, because a client retrying a day later is making a new
 * request rather than repeating an old one, so keeping them costs storage and
 * buys nothing.
 *
 * On more than one instance every instance runs this. That is harmless: the
 * delete is by age, so a second instance simply finds nothing left to remove.
 * A leader election would be machinery with no problem to solve here.
 */
@Injectable()
export class IdempotencyRetentionService {
  private readonly logger = new Logger(IdempotencyRetentionService.name);
  private readonly retentionHours: number;

  constructor(
    private readonly action: IdempotencyModelAction,
    configService: ConfigService,
  ) {
    this.retentionHours =
      configService.getOrThrow<IdempotencyConfig>('idempotency').retentionHours;
  }

  @Cron(CronExpression.EVERY_HOUR, { name: 'idempotency-retention' })
  async sweep(): Promise<void> {
    const cutoff = new Date(Date.now() - this.retentionHours * 60 * 60 * 1000);

    try {
      const removed = await this.action.deleteOlderThan(cutoff);

      if (removed > 0) {
        this.logger.log({
          event: 'idempotency.retention.swept',
          removed,
          olderThan: cutoff.toISOString(),
        });
      }
    } catch (error) {
      // A failed sweep must never take the process down. The only consequence
      // is that some rows survive an extra hour until the next run.
      this.logger.error({
        event: 'idempotency.retention.failed',
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
