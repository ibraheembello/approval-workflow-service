import {
  Controller,
  Get,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ErrorCode } from '../../../common/enums/error-code.enum';
import { Envelope } from '../../../common/interfaces/envelope.interface';
import * as SYS_MSG from '../../../constants/system.messages';
import { HealthReport } from '../interfaces/health-report.interface';
import { HealthService } from '../services/health.service';

/**
 * Deliberately mounted outside the versioned API prefix, at `/health`, because
 * orchestrators and uptime monitors expect a fixed path that does not move
 * when the API is versioned.
 */
@ApiTags('health')
@Controller('health')
@SkipThrottle()
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({
    summary: 'Report service and database health',
    description:
      'Returns 200 when the service can reach its database, and 503 when it cannot. Safe to poll and never rate limited.',
  })
  @ApiResponse({ status: HttpStatus.OK, description: 'Service is healthy.' })
  @ApiResponse({
    status: HttpStatus.SERVICE_UNAVAILABLE,
    description: 'Service is running but the database is unreachable.',
  })
  async check(): Promise<Envelope<HealthReport>> {
    const report = await this.healthService.check();

    if (report.database === 'down') {
      // A failing dependency has to show up as a failing status code. An
      // orchestrator reads the code, not the body.
      throw new ServiceUnavailableException({
        code: ErrorCode.HEALTH_DATABASE_UNAVAILABLE,
        message: SYS_MSG.HEALTH_DATABASE_UNAVAILABLE,
      });
    }

    return {
      statusCode: HttpStatus.OK,
      message: SYS_MSG.HEALTH_OK,
      data: report,
    };
  }
}
