import { DataSource } from 'typeorm';
import { Department } from '../../common/enums/department.enum';
import { PasswordService } from '../../modules/auth/services/password.service';
import { User } from '../../modules/users/entities/user.entity';
import { UserRole } from '../../modules/users/enums/user-role.enum';

/**
 * The accounts the seed creates.
 *
 * Chosen so every rule in the decision policy can be exercised by hand against
 * a running service:
 *
 *  - two departments, so a reviewer can be shown refusing another department's
 *    request
 *  - a reviewer who is also a requester, so self decision can be demonstrated
 *  - an inactive account, so a deactivated user can be shown being refused
 *  - an admin, who decides across departments but still cannot decide their own
 */
export interface SeedUserDefinition {
  email: string;
  full_name: string;
  role: UserRole;
  department: Department;
  is_active: boolean;
  note: string;
}

export const SEED_USERS: readonly SeedUserDefinition[] = [
  {
    email: 'grace.requester@example.com',
    full_name: 'Grace Adeyemi',
    role: UserRole.REQUESTER,
    department: Department.FINANCE,
    is_active: true,
    note: 'Raises finance requests.',
  },
  {
    email: 'tunde.requester@example.com',
    full_name: 'Tunde Bakare',
    role: UserRole.REQUESTER,
    department: Department.TECHNOLOGY,
    is_active: true,
    note: 'Raises technology requests. Cannot see Grace’s requests.',
  },
  {
    email: 'amina.reviewer@example.com',
    full_name: 'Amina Yusuf',
    role: UserRole.REVIEWER,
    department: Department.FINANCE,
    is_active: true,
    note: 'Decides finance requests only.',
  },
  {
    email: 'peter.reviewer@example.com',
    full_name: 'Peter Okonkwo',
    role: UserRole.REVIEWER,
    department: Department.TECHNOLOGY,
    is_active: true,
    note: 'Decides technology requests. Refused on finance requests.',
  },
  {
    email: 'sade.admin@example.com',
    full_name: 'Sade Balogun',
    role: UserRole.ADMIN,
    department: Department.OPERATIONS,
    is_active: true,
    note: 'Decides in any department, but never their own request.',
  },
  {
    email: 'inactive.reviewer@example.com',
    full_name: 'Dormant Account',
    role: UserRole.REVIEWER,
    department: Department.FINANCE,
    is_active: false,
    note: 'Deactivated. Correct credentials are still refused.',
  },
];

/**
 * Creates the seed accounts, skipping any that already exist.
 *
 * Safe to run more than once: it never updates or deletes an existing row, so
 * running it against a database that already has data cannot destroy anything.
 */
export async function seedUsers(
  dataSource: DataSource,
  plainPassword: string,
): Promise<{ created: string[]; skipped: string[] }> {
  const repository = dataSource.getRepository(User);
  const passwordService = new PasswordService();

  const created: string[] = [];
  const skipped: string[] = [];

  for (const definition of SEED_USERS) {
    const email = definition.email.trim().toLowerCase();
    const existing = await repository.findOne({ where: { email } });

    if (existing !== null) {
      skipped.push(email);
      continue;
    }

    await repository.save(
      repository.create({
        email,
        full_name: definition.full_name,
        password_hash: await passwordService.hash(plainPassword),
        role: definition.role,
        department: definition.department,
        is_active: definition.is_active,
      }),
    );

    created.push(email);
  }

  return { created, skipped };
}
