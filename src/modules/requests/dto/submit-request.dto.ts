import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  Min,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Department } from '../../../common/enums/department.enum';

/** Trims a string field, leaving anything else for the validator to reject. */
const trimmed = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

export class SubmitRequestDto {
  @ApiProperty({
    example: 'New monitoring subscription for the payments team',
    maxLength: 200,
  })
  @trimmed()
  @IsString()
  @MinLength(5)
  @MaxLength(200)
  title: string;

  @ApiProperty({
    example:
      'Annual subscription covering alerting and uptime checks for the payments platform.',
    maxLength: 5000,
  })
  @trimmed()
  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  description: string;

  @ApiProperty({
    enum: Department,
    example: Department.FINANCE,
    description:
      'Which department reviews this request. Determines who is allowed to decide it.',
  })
  @IsEnum(Department)
  department: Department;

  @ApiPropertyOptional({
    example: 4500.5,
    description:
      'Optional cost, to two decimal places. Amounts are single currency; see the README.',
  })
  @IsOptional()
  // Rejects NaN, Infinity and anything with more than two decimal places,
  // which the numeric column would otherwise silently round.
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0)
  // Matches numeric(14,2) in the schema. Without this, a larger value reaches
  // the database and fails there as a 500 rather than here as a clear 400.
  @Max(999_999_999_999.99)
  amount?: number;
}
