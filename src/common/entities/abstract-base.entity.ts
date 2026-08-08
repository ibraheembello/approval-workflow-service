import {
  CreateDateColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Shared columns for entities that can be changed after they are created.
 *
 * Deliberately not used by RequestActivity. An activity row is never updated,
 * so giving it an `updated_at` column would advertise a capability the append
 * only trigger exists to forbid.
 */
export abstract class AbstractBaseEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at: Date;
}
