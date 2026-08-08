import {
  ActorDto,
  RequestActivityDto,
  RequestDetailDto,
  RequestSummaryDto,
} from '../dto/request-response.dto';
import { RequestActivity } from '../entities/request-activity.entity';
import { Request } from '../entities/request.entity';

/**
 * Translates entities into response shapes.
 *
 * Database columns are snake_case and API responses are camelCase, and the two
 * are converted here rather than anywhere else. Doing it in one place means a
 * column rename cannot ripple into a breaking API change by accident.
 *
 * Fields are copied one by one on purpose. Spreading the entity would send
 * every column ever added to it, so a future column holding something private
 * would appear in responses without anyone deciding it should.
 */

/** Dates are serialised as ISO 8601 UTC, so clients never have to guess. */
function toIso(value: Date): string {
  return value.toISOString();
}

function toActor(
  id: string,
  user: { id: string; full_name: string } | null | undefined,
): ActorDto {
  // A user row is only missing when the relation was not loaded, which is a
  // programming error rather than a state the API should hide. Falling back to
  // the id keeps the response well formed and makes the omission visible.
  return {
    id: user?.id ?? id,
    fullName: user?.full_name ?? 'Unknown user',
  };
}

export function toRequestSummary(request: Request): RequestSummaryDto {
  return {
    id: request.id,
    title: request.title,
    department: request.department,
    status: request.status,
    amount: request.amount,
    requester: toActor(request.requester_id, request.requester),
    version: request.version,
    createdAt: toIso(request.created_at),
    updatedAt: toIso(request.updated_at),
  };
}

export function toRequestActivity(
  activity: RequestActivity,
): RequestActivityDto {
  return {
    id: activity.id,
    type: activity.type,
    fromStatus: activity.from_status,
    toStatus: activity.to_status,
    note: activity.note,
    actor: toActor(activity.actor_id, activity.actor),
    createdAt: toIso(activity.created_at),
  };
}

export function toRequestDetail(request: Request): RequestDetailDto {
  // Oldest first, so reading top to bottom replays what happened in order.
  const activities = [...(request.activities ?? [])]
    .sort((a, b) => a.created_at.getTime() - b.created_at.getTime())
    .map(toRequestActivity);

  return {
    ...toRequestSummary(request),
    description: request.description,
    decidedAt: request.decided_at === null ? null : toIso(request.decided_at),
    activities,
  };
}
