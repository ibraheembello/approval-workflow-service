import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { DecisionOutcome } from '../enums/decision-outcome.enum';

export class DecideRequestDto {
  @ApiProperty({
    enum: DecisionOutcome,
    example: DecisionOutcome.APPROVE,
    description:
      'APPROVE and REJECT are final. RETURN sends the request back so the requester can correct and resubmit it.',
  })
  @IsEnum(DecisionOutcome)
  outcome: DecisionOutcome;

  @ApiPropertyOptional({
    example:
      'Costs exceed the quarterly budget. Reduce the scope and resubmit.',
    description:
      'Required when rejecting or returning, optional when approving. Someone told no is owed a reason; someone told yes is not.',
    maxLength: 2000,
  })
  @ValidateIf(
    (dto: DecideRequestDto) => dto.outcome !== DecisionOutcome.APPROVE,
  )
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  note?: string;
}
