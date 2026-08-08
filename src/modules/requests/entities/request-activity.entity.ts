import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { ActivityType } from '../enums/activity-type.enum';
import { RequestStatus } from '../enums/request-status.enum';
import { Request } from './request.entity';

/**
 * One immutable line in a request's history.
 *
 * This table is append only. The database refuses UPDATE and DELETE through a
 * trigger created in the initial migration, so the guarantee holds even against
 * code that bypasses this application entirely.
 *
 * It does not extend AbstractBaseEntity, because that would add an `updated_at`
 * column to a row that can never be updated.
 */
@Entity('request_activities')
// Serves reading one request's history, newest first. The only query this
// table ever answers.
@Index('idx_request_activities_request_created', ['request_id', 'created_at'])
export class RequestActivity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  request_id: string;

  @ManyToOne(() => Request, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'request_id' })
  request: Request;

  /** Who performed the action. Never null: every entry is attributable. */
  @Column({ type: 'uuid' })
  actor_id: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'actor_id' })
  actor: User;

  @Column({
    type: 'enum',
    enum: ActivityType,
    enumName: 'request_activity_type_enum',
  })
  type: ActivityType;

  /**
   * The status either side of this entry. Both null for a comment, which
   * records that something was said without moving the request.
   *
   * Storing the pair rather than only the new status means the history can be
   * read on its own, without replaying every earlier row to work out where the
   * request was at the time.
   */
  @Column({
    type: 'enum',
    enum: RequestStatus,
    enumName: 'request_status_enum',
    nullable: true,
  })
  from_status: RequestStatus | null;

  @Column({
    type: 'enum',
    enum: RequestStatus,
    enumName: 'request_status_enum',
    nullable: true,
  })
  to_status: RequestStatus | null;

  /** The reviewer's reason or the commenter's note. */
  @Column({ type: 'text', nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;
}
