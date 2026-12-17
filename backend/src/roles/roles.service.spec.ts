import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { RolesService } from './roles.service';

describe('RolesService', () => {
  const SUPER_ADMIN_ID = 99;
  const MANAGER_ID = 5;

  const makeService = () => {
    const rolesRepository = {
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => ({ id: 10, ...v })),
      findOne: jest.fn(async ({ where }: any) => {
        if (where?.name === 'super_admin') {
          return { id: SUPER_ADMIN_ID, name: 'super_admin' };
        }
        return null;
      }),
      delete: jest.fn(async () => ({ affected: 1 })),
      createQueryBuilder: jest.fn(),
    };
    const permissionsRepository = {
      findBy: jest.fn(async () => []),
    };
    const auditService = { log: jest.fn(async () => undefined) };

    const service = new RolesService(
      rolesRepository as any,
      permissionsRepository as any,
      auditService as any,
    );

    return { service, rolesRepository, permissionsRepository, auditService };
  };

  describe('create', () => {
    it('chặn người không phải super_admin gán quyền manage/all cho role mới', async () => {
      const { service, permissionsRepository } = makeService();
      permissionsRepository.findBy.mockResolvedValue([
        { id: 1, action: 'manage', subject: 'all' },
      ]);

      await expect(
        service.create(
          { name: 'escalated', permissionIds: [1] } as any,
          { id: 2, username: 'manager', roles: [MANAGER_ID] } as any,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('cho phép super_admin tạo role kèm quyền manage/all', async () => {
      const { service, permissionsRepository, auditService } = makeService();
      permissionsRepository.findBy.mockResolvedValue([
        { id: 1, action: 'manage', subject: 'all' },
      ]);

      const saved = await service.create(
        { name: 'power_role', permissionIds: [1] },
        { id: 1, username: 'sa', roles: [SUPER_ADMIN_ID] },
      );

      expect(saved.name).toBe('power_role');
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'create', subject: 'Role' }),
      );
    });

    it('trả 409 khi trùng tên vai trò', async () => {
      const { service, rolesRepository } = makeService();
      rolesRepository.save.mockRejectedValue({ errno: 1062 });

      await expect(
        service.create(
          { name: 'dup' } as any,
          {
            id: 1,
            username: 'sa',
            roles: [SUPER_ADMIN_ID],
          } as any,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('update', () => {
    it('chặn đổi tên hoặc vô hiệu hóa role super_admin kể cả khi là super_admin', async () => {
      const { service, rolesRepository } = makeService();
      rolesRepository.findOne.mockImplementation(async ({ where }: any) => {
        if (where?.id === SUPER_ADMIN_ID || where?.name === 'super_admin') {
          return {
            id: SUPER_ADMIN_ID,
            name: 'super_admin',
            isActive: true,
            permissions: [],
          };
        }
        return null;
      });

      const saUser = { id: 1, username: 'sa', roles: [SUPER_ADMIN_ID] } as any;

      await expect(
        service.update(SUPER_ADMIN_ID, { name: 'renamed' }, saUser),
      ).rejects.toThrow(/đổi tên/);

      await expect(
        service.update(SUPER_ADMIN_ID, { isActive: false }, saUser),
      ).rejects.toThrow(/vô hiệu hóa/);
    });

    it('chặn người không phải super_admin gán quyền subject=all khi update role', async () => {
      const { service, rolesRepository, permissionsRepository } = makeService();
      rolesRepository.findOne.mockImplementation(async ({ where }: any) => {
        if (where?.id === 5) {
          return { id: 5, name: 'editor', isActive: true, permissions: [] };
        }
        if (where?.name === 'super_admin') {
          return { id: SUPER_ADMIN_ID, name: 'super_admin' };
        }
        return null;
      });
      permissionsRepository.findBy.mockResolvedValue([
        { id: 2, action: 'read', subject: 'all' },
      ]);

      await expect(
        service.update(5, { permissionIds: [2] }, {
          id: 2,
          username: 'manager',
          roles: [MANAGER_ID],
        } as any),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('remove', () => {
    it('chặn xóa vai trò super_admin kể cả khi người gọi là super_admin', async () => {
      const { service, rolesRepository } = makeService();
      rolesRepository.findOne.mockResolvedValue({
        id: SUPER_ADMIN_ID,
        name: 'super_admin',
      });

      await expect(
        service.remove(SUPER_ADMIN_ID, {
          id: 1,
          username: 'sa',
          roles: [SUPER_ADMIN_ID],
        } as any),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('ném NotFound khi role không tồn tại', async () => {
      const { service, rolesRepository } = makeService();
      rolesRepository.findOne.mockResolvedValue(null);
      rolesRepository.delete.mockResolvedValue({ affected: 0 });

      await expect(service.remove(999)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
