import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../../../common/decorators/public.decorator';
import { Envelope } from '../../../common/interfaces/envelope.interface';
import * as SYS_MSG from '../../../constants/system.messages';
import { LoginDto } from '../dto/login.dto';
import { LoginResponseDto } from '../dto/login-response.dto';
import { AuthService } from '../services/auth.service';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @Public()
  // 200 rather than 201. Signing in does not create anything; it exchanges
  // credentials for a token.
  @HttpCode(HttpStatus.OK)
  // Far tighter than the global limit. This is the one endpoint where guessing
  // repeatedly is the whole attack.
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @ApiOperation({
    summary: 'Exchange email and password for a bearer token',
    description:
      'An unknown email and a wrong password return the same error, so this endpoint cannot be used to discover which addresses have accounts. Rate limited to 5 attempts per minute.',
  })
  @ApiBody({ type: LoginDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Signed in. The response carries the bearer token.',
    type: LoginResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.UNAUTHORIZED,
    description: 'AUTH_INVALID_CREDENTIALS. Email or password is wrong.',
  })
  @ApiResponse({
    status: HttpStatus.FORBIDDEN,
    description: 'AUTH_ACCOUNT_INACTIVE. The account has been deactivated.',
  })
  @ApiResponse({
    status: HttpStatus.TOO_MANY_REQUESTS,
    description: 'RATE_LIMIT_EXCEEDED. Too many attempts.',
  })
  async login(@Body() dto: LoginDto): Promise<Envelope<LoginResponseDto>> {
    const data = await this.authService.login(dto);

    return {
      statusCode: HttpStatus.OK,
      message: SYS_MSG.AUTH_LOGIN_SUCCESSFUL,
      data,
    };
  }
}
