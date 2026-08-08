import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { JwtConfig } from '../../../config/configuration';
import { User } from '../../users/entities/user.entity';
import { UserModelAction } from '../../users/actions/user.action';
import { LoginDto } from '../dto/login.dto';
import { LoginResponseDto } from '../dto/login-response.dto';
import { accountInactive, invalidCredentials } from '../exceptions/auth.errors';
import { JwtPayload } from '../interfaces/jwt-payload.interface';
import { PasswordService } from './password.service';

/**
 * A hash of a value nobody knows, used when no account matched.
 *
 * Without it, a request for an unknown address would return in the time it
 * takes to run one query, while a wrong password would additionally spend tens
 * of milliseconds hashing. That difference is measurable from outside and turns
 * sign in into a way to find out which addresses have accounts. Verifying
 * against this constant makes both paths cost the same.
 */
const ABSENT_USER_HASH =
  'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly jwtConfig: JwtConfig;

  constructor(
    private readonly userAction: UserModelAction,
    private readonly passwordService: PasswordService,
    private readonly jwtService: JwtService,
    configService: ConfigService,
  ) {
    this.jwtConfig = configService.getOrThrow<JwtConfig>('jwt');
  }

  /**
   * Exchanges an email and password for a bearer token.
   *
   * An unknown address and a wrong password produce the same error, after the
   * same amount of work. A deactivated account is told so, but only after
   * proving it owns the account.
   */
  async login(dto: LoginDto): Promise<LoginResponseDto> {
    const user = await this.userAction.findByEmailWithPasswordHash(dto.email);

    const passwordMatches = await this.passwordService.verify(
      user?.password_hash ?? ABSENT_USER_HASH,
      dto.password,
    );

    if (user === null || !passwordMatches) {
      // Logged without the attempted password, and at warn rather than error:
      // a failed sign in is expected traffic, not a fault.
      this.logger.warn({
        event: 'auth.login.failed',
        email: dto.email,
      });

      throw invalidCredentials();
    }

    if (!user.is_active) {
      this.logger.warn({
        event: 'auth.login.inactive_account',
        userId: user.id,
      });

      throw accountInactive();
    }

    this.logger.log({ event: 'auth.login.succeeded', userId: user.id });

    return {
      accessToken: await this.issueToken(user),
      expiresIn: this.jwtConfig.expiresIn,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        role: user.role,
        department: user.department,
      },
    };
  }

  /**
   * Signs a token carrying only the user's id.
   *
   * Role and department are left out on purpose, so there is exactly one
   * source of truth for what a user may do and it is always current. See the
   * note on JwtPayload.
   */
  private async issueToken(user: User): Promise<string> {
    const payload: JwtPayload = { sub: user.id };

    return this.jwtService.signAsync(payload);
  }
}
