import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({
    example: 'grace.finance@example.com',
    description: 'Registered email address. Case insensitive.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail({}, { message: 'email must be a valid email address' })
  @MaxLength(255)
  email: string;

  @ApiProperty({ example: 'ChangeMe123!', description: 'Account password.' })
  @IsString()
  // A minimum length only, and a generous maximum. The maximum exists so an
  // enormous body cannot be used to make the service burn CPU hashing it.
  @MinLength(8)
  @MaxLength(1024)
  password: string;
}
