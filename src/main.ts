import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { configureApp, setUpApiDocumentation } from './bootstrap';
import { AppConfig } from './config/configuration';

async function bootstrap(): Promise<void> {
  // Buffer startup logs so nothing is written before the structured logger is
  // attached, which keeps the log stream in one consistent format.
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  app.useLogger(app.get(Logger));

  const appConfig = app.get(ConfigService).getOrThrow<AppConfig>('app');

  configureApp(app, appConfig);

  if (!appConfig.isProduction) {
    setUpApiDocumentation(app, appConfig);
  }

  // Lets in flight requests finish and closes the database pool cleanly when
  // the container receives SIGTERM.
  app.enableShutdownHooks();

  await app.listen(appConfig.port, '0.0.0.0');
}

void bootstrap();
