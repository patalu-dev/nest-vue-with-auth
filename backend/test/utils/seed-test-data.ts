import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { Permission } from '../../src/permissions/entities/permission.entity';
import { Role } from '../../src/roles/entities/role.entity';
import { User } from '../../src/users/entities/user.entity';

export const TEST_PASSWORD = 'Test1234!';

const PERMISSIONS: Array<{
  name: string;
  action: string;
  subject: string;
  inverted?: boolean;
}> = [
  { name: 'manage all', action: 'manage', subject: 'all' },
  { name: 'read all', action: 'read', subject: 'all' },
  { name: 'read User', action: 'read', subject: 'User' },
  { name: 'view User', action: 'view', subject: 'User' },
  {
    name: 'deny Role',
    action: 'create,update,delete,view',
    subject: 'Role',
    inverted: true,
  },
  {
    name: 'deny Permission',
    action: 'create,update,view,delete',
    subject: 'Permission',
    inverted: true,
  },
];

const ROLES: Array<{ name: string; permissions: string[] }> = [
  { name: 'super_admin', permissions: ['manage all'] },
  {
    name: 'admin',
    permissions: ['manage all', 'deny Role', 'deny Permission'],
  },
  { name: 'user', permissions: [] },
  { name: 'reader', permissions: ['read User'] },
  { name: 'viewer', permissions: ['view User'] },
];

const USERS: Array<{
  username: string;
  role: string;
  isActive?: boolean;
  locked?: boolean;
  mustChangePassword?: boolean;
}> = [
  { username: 'sa', role: 'super_admin' },
  { username: 'admin', role: 'admin' },
  { username: 'user', role: 'user' },
  { username: 'read_user', role: 'reader' },
  { username: 'view_user', role: 'viewer' },
  { username: 'inactive', role: 'user', isActive: false },
  { username: 'locked', role: 'user', locked: true },
  {
    username: 'must_change',
    role: 'reader',
    mustChangePassword: true,
  },
];

export async function seedTestData(dataSource: DataSource) {
  const permissionRepo = dataSource.getRepository(Permission);
  const roleRepo = dataSource.getRepository(Role);
  const userRepo = dataSource.getRepository(User);

  const permissions: Record<string, Permission> = {};
  for (const def of PERMISSIONS) {
    permissions[def.name] = await permissionRepo.save(
      permissionRepo.create({
        name: def.name,
        action: def.action,
        subject: def.subject,
        description: def.name,
        inverted: def.inverted ?? false,
      }),
    );
  }

  const roles: Record<string, Role> = {};
  for (const def of ROLES) {
    roles[def.name] = await roleRepo.save(
      roleRepo.create({
        name: def.name,
        description: def.name,
        permissions: def.permissions.map((name) => permissions[name]),
      }),
    );
  }

  // Hash 1 lần dùng chung để test nhanh (bcrypt cost 10).
  const password = await bcrypt.hash(TEST_PASSWORD, 10);
  const users: Record<string, User> = {};
  for (const def of USERS) {
    const user = userRepo.create({
      name: def.username,
      username: def.username,
      password,
      isActive: def.isActive ?? true,
      mustChangePassword: def.mustChangePassword ?? false,
      lockedUntil: def.locked ? new Date(Date.now() + 60 * 60 * 1000) : null,
      roles: [roles[def.role]],
    });
    users[def.username] = await userRepo.save(user);
  }

  return { permissions, roles, users };
}
