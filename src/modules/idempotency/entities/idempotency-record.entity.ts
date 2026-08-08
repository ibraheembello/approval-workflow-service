import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { IdempotencyStatus } from '../enums/idempotency-status.enum';

/**
 * One claimed idempotency key and, once the work finishes, the response to
 * replay if the same request arrives again.
 *
 * Keys are scoped to the user who used them. Two clients picking the same key
 * is entirely likely, and without that scope one of them would be handed the
 * other's response.
 */
@Entity('idempotency_records')
// One claim per key per user. This constraint is the whole mechanism: two
// simultaneous requests race to insert, the database picks a winner, and the
// loser reads the winner's row instead of repeating the work.
@Index('idx_idempotency_records_user_key', ['user_id', 'key'], { unique: true })
// Supports the retention sweep, which deletes by age.
@Index('idx_idempotency_records_created', ['created_at'])
export class IdempotencyRecord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The value the client sent in the Idempotency-Key header. */
  @Column({ type: 'varchar', length: 200 })
  key: string;

  @Column({ type: 'uuid' })
  user_id: string;

  /**
   * Which operation the key was used for, as method and route.
   *
   * Stored so that reusing a key on a different endpoint is refused rather
   * than silently replaying an unrelated response.
   */
  @Column({ type: 'varchar', length: 255 })
  endpoint: string;

  /**
   * SHA-256 of the request body.
   *
   * A retry has to be the same request. Reusing a key with different content
   * is a client bug, and answering it with the first response would hide that
   * bug behind a success.
   */
  @Column({ type: 'varchar', length: 64 })
  request_fingerprint: string;

  @Column({
    type: 'enum',
    enum: IdempotencyStatus,
    enumName: 'idempotency_status_enum',
  })
  status: IdempotencyStatus;

  /**
   * The response to replay, held as a serialised JSON document.
   *
   * Stored as text rather than jsonb because the contents are whatever the
   * handler returned, and a column typed to hold arbitrary JSON cannot also be
   * type checked at compile time. Nothing queries inside this value, so the
   * only thing jsonb would add here is a type the code cannot express.
   *
   * Only successful responses are kept. A failed request removes its claim so
   * a retry is free to try again, which is what a client expects after a
   * server error.
   */
  @Column({ type: 'text', nullable: true })
  response_body: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @Column({ type: 'timestamptz', nullable: true })
  completed_at: Date | null;
}
