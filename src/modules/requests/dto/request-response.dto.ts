import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Department } from '../../../common/enums/department.enum';
import { ActivityType } from '../enums/activity-type.enum';
import { RequestStatus } from '../enums/request-status.enum';

/** Who did something, or who raised a request. Never carries an email hash. */
export class ActorDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'Grace Adeyemi' })
  fullName: string;
}

/**
 * What a list returns for each request.
 *
 * Deliberately carries no activity history. Including a count or a most recent
 * entry would mean either a query per row or a more complicated one, and no
 * caller has asked for it. The full history is one request away on the detail
 * endpoint.
 */
export class RequestSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: 'New monitoring subscription for the payments team' })
  title: string;

  @ApiProperty({ enum: Department })
  department: Department;

  @ApiProperty({ enum: RequestStatus })
  status: RequestStatus;

  @ApiProperty({
    nullable: true,
    example: 4500.5,
    description: 'Null when the request carries no cost.',
  })
  amount: number | null;

  @ApiProperty({ type: ActorDto })
  requester: ActorDto;

  @ApiProperty({
    example: 3,
    description:
      'Increments on every state change. Compare it to tell whether the request has moved since you last read it.',
  })
  version: number;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;

  @ApiProperty({ format: 'date-time' })
  updatedAt: string;
}

/** One immutable line of history. */
export class RequestActivityDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: ActivityType })
  type: ActivityType;

  @ApiProperty({
    enum: RequestStatus,
    nullable: true,
    description: 'Null for a comment, and for the original submission.',
  })
  fromStatus: RequestStatus | null;

  @ApiProperty({
    enum: RequestStatus,
    nullable: true,
    description: 'Null for a comment, which never moves the request.',
  })
  toStatus: RequestStatus | null;

  @ApiProperty({
    nullable: true,
    example: 'Costs exceed the quarterly budget.',
  })
  note: string | null;

  @ApiProperty({ type: ActorDto })
  actor: ActorDto;

  @ApiProperty({ format: 'date-time' })
  createdAt: string;
}

/** A single request with its full history, oldest entry first. */
export class RequestDetailDto extends RequestSummaryDto {
  @ApiProperty({ example: 'Annual subscription covering alerting and uptime.' })
  description: string;

  @ApiPropertyOptional({
    format: 'date-time',
    nullable: true,
    description: 'Set only once the request has been approved or rejected.',
  })
  decidedAt: string | null;

  @ApiProperty({
    type: [RequestActivityDto],
    description:
      'Append only. Entries are never edited or removed, and the database enforces that with a trigger.',
  })
  activities: RequestActivityDto[];
}
