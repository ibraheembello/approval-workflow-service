import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule, JwtSignOptions } from '@nestjs/jwt';
import { JwtConfig } from '../../config/configuration';
import { UsersModule } from '../users/users.module';
import { AuthController } from './controllers/auth.controller';
import { AuthService } from './services/auth.service';
import { PasswordService } from './services/password.service';

@Module({
  imports: [
    UsersModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const jwt = config.getOrThrow<JwtConfig>('jwt');
        return {
          secret: jwt.secret,
          signOptions: {
            // The signing library types this as a narrow set of literal
            // strings. The value is validated against the same grammar in the
            // environment schema, so it is already known to be well formed by
            // the time it reaches here.
            expiresIn: jwt.expiresIn as JwtSignOptions['expiresIn'],
          },
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [AuthService, PasswordService],
  // JwtModule is exported because the global authentication guard verifies
  // tokens and is constructed outside this module.
  exports: [PasswordService, JwtModule],
})
export class AuthModule {}
