import { AbilityFactory } from './ability.factory';

describe('AbilityFactory', () => {
  const buildFactory = (permissions: any[]) => {
    const role = {
      id: 1,
      name: 'admin',
      isActive: true,
      permissions,
    };
    const qb = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([role]),
    };
    const repository = {
      createQueryBuilder: jest.fn().mockReturnValue(qb),
    };
    return new AbilityFactory(repository as any);
  };

  // admin: manage all + các rule inverted chặn Role/Permission
  const adminPermissions = [
    { action: 'manage', subject: 'all', inverted: false, conditions: null },
    {
      action: 'create,update,delete,view',
      subject: 'Role',
      inverted: true,
      conditions: null,
    },
    {
      action: 'create,update,view,delete',
      subject: 'Permission',
      inverted: true,
      conditions: null,
    },
  ];

  it('deny-overrides bất kể thứ tự permission trong DB', async () => {
    for (const permissions of [
      adminPermissions,
      [...adminPermissions].reverse(),
    ]) {
      const ability = await buildFactory(permissions).createForUser({
        id: 1,
        username: 'admin',
        roles: [1],
      });

      // Quyền thường vẫn hoạt động
      expect(ability.can('read', 'User')).toBe(true);
      expect(ability.can('update', 'User')).toBe(true);

      // Rule inverted phải thắng manage-all
      expect(ability.can('update', 'Role')).toBe(false);
      expect(ability.can('delete', 'Role')).toBe(false);
      expect(ability.can('create', 'Permission')).toBe(false);
      expect(ability.can('update', 'Permission')).toBe(false);
    }
  });

  it('không có role thì không có quyền', async () => {
    const factory = new AbilityFactory({} as any);
    const ability = await factory.createForUser({
      id: 1,
      username: 'nobody',
      roles: [],
    });

    expect(ability.can('read', 'User')).toBe(false);
    expect(ability.can('manage', 'all')).toBe(false);
  });
});
