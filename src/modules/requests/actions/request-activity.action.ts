import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { RequestActivity } from '../entities/request-activity.entity';
import { ActivityType } from '../enums/activity-type.enum';
import { RequestStatus } from '../enums/request-status.enum';

export interface AppendActivityInput {
  request_id: string;
  actor_id: string;
  type: ActivityType;
  from_status: RequestStatus | null;
  to_status: RequestStatus | null;
  note: string | null;
}

/**
 * The only way to write to the activity history.
 *
 * This class exposes exactly one operation, and it appends. There is no
 * update, no delete and no save that could overwrite an existing row, so the
 * append only rule cannot be broken by reaching for the wrong method.
 *
 * The database enforces the same rule with a trigger, which covers anything
 * that writes without going through this application at all. Both layers say
 * the same thing on purpose: one is a guardrail for developers, the other is
 * the actual guarantee.
 */
@Injectable()
export class RequestActivityModelAction {
  /**
   * Appends one entry inside the caller's transaction.
   *
   * Taking the manager rather than opening its own is what keeps the entry and
   * the state change atomic. If they were separate transactions, a failure
   * between them would leave either a state change with no record of who made
   * it, or a record of a change that never happened.
   */
  async appendWithin(
    manager: EntityManager,
    input: AppendActivityInput,
  ): Promise<RequestActivity> {
    const activity = manager.create(RequestActivity, input);

    return manager.save(RequestActivity, activity);
  }
}
