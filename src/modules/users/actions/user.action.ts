import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../entities/user.entity';

/**
 * All database access for users lives here.
 *
 * Services depend on this class rather than on a repository, so every query
 * against the users table is written in one file where it can be reviewed,
 * indexed and changed without hunting through business logic.
 */
@Injectable()
export class UserModelAction {
  constructor(
    @InjectRepository(User)
    private readonly repository: Repository<User>,
  ) {}

  /**
   * Used on every authenticated request to resolve the token's subject.
   * A primary key lookup, so it stays cheap enough to do per request.
   */
  async findById(id: string): Promise<User | null> {
    return this.repository.findOne({ where: { id } });
  }

  /**
   * Used only for sign in.
   *
   * The password hash is excluded from selection at the entity level, so it
   * has to be asked for explicitly here. That is deliberate: a hash can only
   * ever reach memory through a call that visibly requested it.
   */
  async findByEmailWithPasswordHash(email: string): Promise<User | null> {
    return this.repository
      .createQueryBuilder('user')
      .addSelect('user.password_hash')
      .where('user.email = :email', { email: normaliseEmail(email) })
      .getOne();
  }
}

/**
 * Addresses are stored lower cased and trimmed, and a database check
 * constraint holds that invariant. Normalising every lookup the same way is
 * what makes "Alice@Example.com" and "alice@example.com" the same account.
 */
export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}
