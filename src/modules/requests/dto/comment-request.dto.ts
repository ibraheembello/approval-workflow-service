import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class CommentRequestDto {
  @ApiProperty({
    example: 'Finance has confirmed the budget line for this.',
    maxLength: 2000,
    description:
      'Comments are allowed in any state, including after a decision, and never change the request.',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  note: string;
}
