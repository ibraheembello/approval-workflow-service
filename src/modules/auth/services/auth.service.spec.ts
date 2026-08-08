/// <reference types="jest" />
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Department } from '../../../common/enums/department.enum';
import { ErrorCode } from '../../../common/enums/error-code.enum';
import { UserModelAction } from '../../users/actions/user.action';
import { User } from '../../users/entities/user.entity';
import { UserRole } from '../../users/enums/user-role.enum';
import { LoginDto } from '../dto/login.dto';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';

const PASSWORD = 'ChangeMe123!';

function buildUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    email: 'amina.reviewer@example.com',
    full_name: 'Amina Yusuf',
    password_hash: 'scrypt$16384$8$1$c2FsdA==$a2V5',
    role: UserRole.REVIEWER,
    department: Department.FINANCE,
    is_active: true,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
}

function loginDto(overrides: Partial<LoginDto> = {}): LoginDto {
  return {
    email: 'amina.reviewer@example.com',
    password: PASSWORD,
    ...overrides,
  };
}

function codeOf(error: unknown): string {
  const response = (error as { getResponse: () => unknown }).getResponse();
  return (response as { code: string }).code;
}

async function rejectionCode(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return codeOf(error);
  }

  throw new Error('expected sign in to fail, but it succeeded');
}

describe('AuthService', () => {
  let userAction: { findByEmailWithPasswordHash: jest.Mock };
  let passwordService: { verify: jest.Mock };
  let jwtService: { signAsync: jest.Mock };
  let service: AuthService;

  beforeEach(() => {
    userAction = { findByEmailWithPasswordHash: jest.fn() };
    passwordService = { verify: jest.fn() };
    jwtService = { signAsync: jest.fn().mockResolvedValue('signed.jwt.token') };

    const configService = {
      getOrThrow: jest.fn().mockReturnValue({
        secret: 'a'.repeat(32),
        expiresIn: '1h',
      }),
    } as unknown as ConfigService;

    service = new AuthService(
      userAction as unknown as UserModelAction,
      passwordService as unknown as PasswordService,
      jwtService as unknown as JwtService,
      configService,
    );
  });

  describe('successful sign in', () => {
    beforeEach(() => {
      userAction.findByEmailWithPasswordHash.mockResolvedValue(buildUser());
      passwordService.verify.mockResolvedValue(true);
    });

    it('returns a token, its lifetime and the caller profile', async () => {
      const result = await service.login(loginDto());

      expect(result).toEqual({
        accessToken: 'signed.jwt.token',
        expiresIn: '1h',
        user: {
          id: 'user-1',
          email: 'amina.reviewer@example.com',
          fullName: 'Amina Yusuf',
          role: UserRole.REVIEWER,
          department: Department.FINANCE,
        },
      });
    });

    // One source of truth for permissions: the database row, read on every
    // request. A role baked into the token would go stale.
    it('signs a token carrying only the subject', async () => {
      await service.login(loginDto());

      expect(jwtService.signAsync).toHaveBeenCalledWith({ sub: 'user-1' });
    });

    it('never returns the password hash', async () => {
      const result = await service.login(loginDto());

      expect(JSON.stringify(result)).not.toContain('scrypt');
    });
  });

  describe('failed sign in', () => {
    it('refuses an unknown email', async () => {
      userAction.findByEmailWithPasswordHash.mockResolvedValue(null);
      passwordService.verify.mockResolvedValue(false);

      await expect(rejectionCode(service.login(loginDto()))).resolves.toBe(
        ErrorCode.AUTH_INVALID_CREDENTIALS,
      );
    });

    it('refuses a wrong password', async () => {
      userAction.findByEmailWithPasswordHash.mockResolvedValue(buildUser());
      passwordService.verify.mockResolvedValue(false);

      await expect(rejectionCode(service.login(loginDto()))).resolves.toBe(
        ErrorCode.AUTH_INVALID_CREDENTIALS,
      );
    });

    // The whole point of the two above returning the same code: sign in must
    // not reveal which addresses have accounts.
    it('reports both the same way', async () => {
      userAction.findByEmailWithPasswordHash.mockResolvedValue(null);
      passwordService.verify.mockResolvedValue(false);
      const unknownEmail = await rejectionCode(service.login(loginDto()));

      userAction.findByEmailWithPasswordHash.mockResolvedValue(buildUser());
      const wrongPassword = await rejectionCode(service.login(loginDto()));

      expect(unknownEmail).toBe(wrongPassword);
    });

    /**
     * Without a comparison against a dummy hash, an unknown address would
     * return after a single query while a wrong password would additionally
     * spend tens of milliseconds hashing. That gap is measurable from outside
     * and turns sign in into an account discovery tool.
     */
    it('still verifies against a dummy hash when no account matched', async () => {
      userAction.findByEmailWithPasswordHash.mockResolvedValue(null);
      passwordService.verify.mockResolvedValue(false);

      await rejectionCode(service.login(loginDto()));

      expect(passwordService.verify).toHaveBeenCalledTimes(1);
      const [usedHash, candidate] = passwordService.verify.mock.calls[0] as [
        string,
        string,
      ];
      expect(usedHash).toMatch(/^scrypt\$/);
      expect(candidate).toBe(PASSWORD);
    });

    it('issues no token when sign in fails', async () => {
      userAction.findByEmailWithPasswordHash.mockResolvedValue(buildUser());
      passwordService.verify.mockResolvedValue(false);

      await rejectionCode(service.login(loginDto()));

      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });
  });

  describe('deactivated account', () => {
    // Told apart from bad credentials, but only reachable by someone who has
    // already proved they own the account, so it leaks nothing.
    it('refuses even with the correct password', async () => {
      userAction.findByEmailWithPasswordHash.mockResolvedValue(
        buildUser({ is_active: false }),
      );
      passwordService.verify.mockResolvedValue(true);

      await expect(rejectionCode(service.login(loginDto()))).resolves.toBe(
        ErrorCode.AUTH_ACCOUNT_INACTIVE,
      );
      expect(jwtService.signAsync).not.toHaveBeenCalled();
    });

    it('reports a wrong password as bad credentials, not as inactive', async () => {
      userAction.findByEmailWithPasswordHash.mockResolvedValue(
        buildUser({ is_active: false }),
      );
      passwordService.verify.mockResolvedValue(false);

      await expect(rejectionCode(service.login(loginDto()))).resolves.toBe(
        ErrorCode.AUTH_INVALID_CREDENTIALS,
      );
    });
  });
});
