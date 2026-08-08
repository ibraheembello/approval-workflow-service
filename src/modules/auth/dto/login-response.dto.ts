import { ApiProperty } from '@nestjs/swagger';
import { Department } from '../../../common/enums/department.enum';
import { UserRole } from '../../users/enums/user-role.enum';

/** The caller's own profile, returned on sign in. Never includes a hash. */
export class AuthenticatedUserDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'grace.finance@example.com' })
  email: string;

  @ApiProperty({ example: 'Grace Adeyemi' })
  fullName: string;

  @ApiProperty({ enum: UserRole, example: UserRole.REVIEWER })
  role: UserRole;

  @ApiProperty({ enum: Department, example: Department.FINANCE })
  department: Department;
}

export class LoginResponseDto {
  @ApiProperty({
    description: 'Send as: Authorization: Bearer <accessToken>',
  })
  accessToken: string;

  @ApiProperty({
    example: '1h',
    description:
      'How long the token remains valid, as configured on the server.',
  })
  expiresIn: string;

  @ApiProperty({ type: AuthenticatedUserDto })
  user: AuthenticatedUserDto;
}
