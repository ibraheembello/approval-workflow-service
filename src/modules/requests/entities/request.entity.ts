import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';
import { AbstractBaseEntity } from '../../../common/entities/abstract-base.entity';
import { Department } from '../../../common/enums/department.enum';
import { User } from '../../users/entities/user.entity';
import { RequestStatus } from '../enums/request-status.enum';
import { RequestActivity } from './request-activity.entity';

/**
 * A departmental request moving through review.
 *
 * `status` is the authoritative current state. The activity history explains
 * how it got there. Both are written in the same transaction, so they can
 * never disagree.
 */
@Entity('requests')
// Serves the reviewer queue: open requests for one department, newest first.
// This is the single hottest query in the service.
@Index('idx_requests_department_status_created', [
  'department',
  'status',
  'created_at',
])
// Serves a requester listing their own requests, newest first.
@Index('idx_requests_requester_created', ['requester_id', 'created_at'])
export class Request extends AbstractBaseEntity {
  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text' })
  description: string;

  /** Decides which reviewers are allowed to act on this request. */
  @Column({ type: 'enum', enum: Department, enumName: 'department_enum' })
  department: Department;

  /**
   * Optional cost attached to the request.
   *
   * Stored as numeric, not a float, because binary floating point cannot
   * represent decimal money exactly. Read back through a transformer so the
   * driver's string never leaks into the response as `"1500.00"`.
   */
  @Column({
    type: 'numeric',
    precision: 14,
    scale: 2,
    nullable: true,
    transformer: {
      to: (value: number | null): number | null => value,
      from: (value: string | null): number | null =>
        value === null ? null : Number(value),
    },
  })
  amount: number | null;

  @Column({
    type: 'enum',
    enum: RequestStatus,
    enumName: 'request_status_enum',
    default: RequestStatus.SUBMITTED,
  })
  status: RequestStatus;

  @Column({ type: 'uuid' })
  requester_id: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'requester_id' })
  requester: User;

  /**
   * Incremented on every state change. Not used for locking, which is handled
   * pessimistically with a row lock, but returned to clients so they can tell
   * whether the request they are looking at has moved on since they read it.
   */
  @Column({ type: 'integer', default: 1 })
  version: number;

  /** Set when the request reaches a final state. Null while it is still open. */
  @Column({ type: 'timestamptz', nullable: true })
  decided_at: Date | null;

  @OneToMany(() => RequestActivity, (activity) => activity.request)
  activities: RequestActivity[];
}
