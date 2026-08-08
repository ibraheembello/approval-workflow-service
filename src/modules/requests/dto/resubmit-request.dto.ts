import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const trimmed = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/**
 * Corrections applied when a returned request is put forward again.
 *
 * Every field is optional, including the note. A requester who answered the
 * reviewer's objection in a comment has already made the correction, and
 * forcing an edit would make them change something just to satisfy the form.
 *
 * The department cannot be changed. Moving a returned request to another
 * department would take it away from the reviewer who is dealing with it and
 * hand it to people who have not seen the history.
 */
export class ResubmitRequestDto {
  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @trimmed()
  @IsString()
  @MinLength(5)
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional({ maxLength: 5000 })
  @IsOptional()
  @trimmed()
  @IsString()
  @MinLength(10)
  @MaxLength(5000)
  description?: string;

  @ApiPropertyOptional({ example: 3200 })
  @IsOptional()
  @IsNumber({ allowInfinity: false, allowNaN: false, maxDecimalPlaces: 2 })
  @Min(0)
  @Max(999_999_999_999.99)
  amount?: number;

  @ApiPropertyOptional({
    example: 'Reduced the scope to two environments as requested.',
    maxLength: 2000,
    description: 'What changed, recorded in the activity history.',
  })
  @IsOptional()
  @trimmed()
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  note?: string;
}
