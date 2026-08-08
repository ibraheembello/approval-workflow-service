import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdempotencyModelAction } from './actions/idempotency.action';
import { IdempotencyRecord } from './entities/idempotency-record.entity';
import { IdempotencyInterceptor } from './interceptors/idempotency.interceptor';
import { IdempotencyRetentionService } from './services/idempotency-retention.service';

@Module({
  imports: [TypeOrmModule.forFeature([IdempotencyRecord])],
  providers: [
    IdempotencyModelAction,
    IdempotencyInterceptor,
    IdempotencyRetentionService,
  ],
  exports: [IdempotencyInterceptor, IdempotencyModelAction],
})
export class IdempotencyModule {}
