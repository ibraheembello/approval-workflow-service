import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LoggerModule } from 'nestjs-pino';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { ThrottlerResponseGuard } from './common/guards/throttler-response.guard';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import {
  AppConfig,
  DatabaseConfig,
  ThrottleConfig,
  loadConfiguration,
} from './config/configuration';
import { buildLoggerOptions } from './config/logger.config';
import { buildDataSourceOptions } from './database/data-source.options';
import { AuthModule } from './modules/auth/auth.module';
import { HealthModule } from './modules/health/health.module';
import { IdempotencyModule } from './modules/idempotency/idempotency.module';
import { RequestsModule } from './modules/requests/requests.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      load: [loadConfiguration],
    }),

    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        buildLoggerOptions(config.getOrThrow<AppConfig>('app')),
    }),

    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        buildDataSourceOptions(config.getOrThrow<DatabaseConfig>('database')),
    }),

    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const throttle = config.getOrThrow<ThrottleConfig>('throttle');

        return {
          throttlers: [{ ttl: throttle.ttlMs, limit: throttle.limit }],
          // Lets the limits be switched off for a whole process. Used by the
          // integration suite, where hundreds of calls in a few seconds would
          // otherwise be throttled and every failure would look like a broken
          // endpoint rather than a hit limit. Defaults to on, so switching it
          // off has to be deliberate.
          skipIf: () => !throttle.enabled,
        };
      },
    }),

    ScheduleModule.forRoot(),

    AuthModule,
    UsersModule,
    IdempotencyModule,
    RequestsModule,
    HealthModule,
  ],
  providers: [
    // Guard order matters and follows cost. Rate limiting is cheapest and
    // runs first. Authentication resolves the caller. Roles then filters on
    // the caller the previous guard attached.

    // On by default for every route. Endpoints that should not be limited opt
    // out explicitly with @SkipThrottle. It can also be switched off wholesale
    // through configuration, which is how the integration suite avoids being
    // throttled in tests that are not about rate limiting.
    { provide: APP_GUARD, useClass: ThrottlerResponseGuard },

    // Every route requires a token unless it is marked @Public. A new
    // endpoint whose author forgets to think about access is closed, not open.
    { provide: APP_GUARD, useClass: JwtAuthGuard },

    { provide: APP_GUARD, useClass: RolesGuard },

    { provide: APP_INTERCEPTOR, useClass: TransformInterceptor },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
