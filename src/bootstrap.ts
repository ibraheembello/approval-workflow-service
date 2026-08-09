import {
  INestApplication,
  RequestMethod,
  ValidationPipe,
} from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import helmet from 'helmet';
import { AppConfig } from './config/configuration';

/**
 * Applies every global concern the running service depends on.
 *
 * Kept out of main.ts so the integration suite can build an application that
 * is configured exactly like the one in production. Tests that quietly skip
 * the validation pipe or the route prefix are testing a different service from
 * the one being shipped, and would pass while the real thing rejects the same
 * request.
 */
export function configureApp(
  app: INestApplication,
  appConfig: AppConfig,
): void {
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
}

/**
 * Mounts the interactive API documentation.
 *
 * Not served in production. The documentation describes every endpoint and its
 * failure modes, which is useful to a developer and equally useful to someone
 * probing the service.
 */
export function setUpApiDocumentation(
  app: INestApplication,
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
