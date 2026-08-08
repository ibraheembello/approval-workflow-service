import { RequestMethod, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { AppConfig } from './config/configuration';

async function bootstrap(): Promise<void> {
  // Buffer startup logs so nothing is written before the structured logger is
  // attached, which keeps the log stream in one consistent format.
  const app = await NestFactory.create(AppModule, { bufferLogs: true });

  app.useLogger(app.get(Logger));

  const appConfig = app.get(ConfigService).getOrThrow<AppConfig>('app');

  app.use(helmet());
  app.use(compression());

  // Health sits outside the versioned prefix so monitoring never has to change
  // when the API is versioned.
  app.setGlobalPrefix(appConfig.apiPrefix, {
    exclude: [{ path: 'health', method: RequestMethod.GET }],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      // Strip anything not declared on the DTO, then reject the request if it
      // was sent anyway. Silently ignoring unknown fields hides client bugs.
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // No origins configured means no cross origin access. An allow list has to
  // be a deliberate decision, never the default.
  app.enableCors({
    origin: appConfig.corsOrigins.length > 0 ? appConfig.corsOrigins : false,
    credentials: true,
  });

  if (!appConfig.isProduction) {
    setUpApiDocumentation(app, appConfig);
  }

  // Lets in flight requests finish and closes the database pool cleanly when
  // the container receives SIGTERM.
  app.enableShutdownHooks();

  await app.listen(appConfig.port, '0.0.0.0');
}

function setUpApiDocumentation(
  app: Awaited<ReturnType<typeof NestFactory.create>>,
  appConfig: AppConfig,
): void {
  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Approval Workflow Service')
      .setDescription(
        'Submit departmental requests and let authorised reviewers approve, reject or return them for correction.',
      )
      .setVersion('1.0.0')
      .addBearerAuth(
        { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        'bearer',
      )
      .build(),
  );

  SwaggerModule.setup(`${appConfig.apiPrefix}/docs`, app, document, {
    swaggerOptions: { persistAuthorization: true },
  });
}

void bootstrap();
