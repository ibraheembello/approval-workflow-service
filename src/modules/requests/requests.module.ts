import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { IdempotencyModule } from '../idempotency/idempotency.module';
import { RequestActivityModelAction } from './actions/request-activity.action';
import { RequestModelAction } from './actions/request.action';
import { RequestsController } from './controllers/requests.controller';
import { RequestActivity } from './entities/request-activity.entity';
import { Request } from './entities/request.entity';
import { RequestsService } from './services/requests.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Request, RequestActivity]),
    IdempotencyModule,
  ],
  controllers: [RequestsController],
  providers: [RequestsService, RequestModelAction, RequestActivityModelAction],
  exports: [RequestsService],
})
export class RequestsModule {}
