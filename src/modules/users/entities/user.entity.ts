import { Column, Entity, Index } from 'typeorm';
import { AbstractBaseEntity } from '../../../common/entities/abstract-base.entity';
import { Department } from '../../../common/enums/department.enum';
import { UserRole } from '../enums/user-role.enum';

@Entity('users')
export class User extends AbstractBaseEntity {
  /**
   * Stored lower cased. Uniqueness is enforced on the stored value, so
   * normalising on the way in is what makes two addresses differing only by
   * case the same account rather than two.
   */
  @Index('idx_users_email', { unique: true })
  @Column({ type: 'varchar', length: 255 })
  email: string;

  @Column({ type: 'varchar', length: 120 })
  full_name: string;

  /**
   * Argon2 hash. Never selected by default, so a careless `find` cannot leak
   * every hash in the table into a log line or a response body. Code that
   * genuinely needs it has to ask for it explicitly.
   */
  @Column({ type: 'varchar', length: 255, select: false })
  password_hash: string;

  @Column({ type: 'enum', enum: UserRole, enumName: 'user_role_enum' })
  role: UserRole;

  /** Which department this user submits for, or reviews for. */
  @Column({ type: 'enum', enum: Department, enumName: 'department_enum' })
  department: Department;

  /**
   * Deactivated users keep their history. Deleting them would either orphan
   * every activity row they wrote or destroy the audit trail, and neither is
   * acceptable in a record that exists to be audited.
   */
  @Column({ type: 'boolean', default: true })
  is_active: boolean;
}
