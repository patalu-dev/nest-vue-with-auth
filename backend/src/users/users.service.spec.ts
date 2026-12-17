import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { UsersService } from './users.service';

describe('UsersService', () => {
  const SUPER_ADMIN_ID = 99;
  const ADMIN_ID = 1;

  const makeService = () => {
    const qbUpdate = {
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      execute: jest.fn(async () => ({ affected: 1 })),
    };
    const usersRepository = {
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
      findOne: jest.fn(),
      findOneBy: jest.fn(),
      update: jest.fn(),
      increment: jest.fn(),
      softDelete: jest.fn(),
      delete: jest.fn(),
      restore: jest.fn(),
      createQueryBuilder: jest.fn(() => qbUpdate),
    };
    const rolesRepository = {
      findOne: jest.fn(async ({ where }: any) =>
        where?.name === 'super_admin'
          ? { id: SUPER_ADMIN_ID, name: 'super_admin' }
          : null,
      ),
      findBy: jest.fn(async () => [{ id: ADMIN_ID, name: 'admin' }]),
      find: jest.fn(async () => [
        { id: ADMIN_ID, name: 'admin' },
        { id: SUPER_ADMIN_ID, name: 'super_admin' },
      ]),
    };
    const auditService = { log: jest.fn(async () => undefined) };
    const service = new UsersService(
      usersRepository as any,
      rolesRepository as any,
      auditService as any,
    );
    return {
      service,
      usersRepository,
      rolesRepository,
      auditService,
      qbUpdate,
    };
  };

  describe('create', () => {
    it('hash mật khẩu, bắt buộc đổi ở lần đăng nhập đầu và ghi audit', async () => {
      const { service, usersRepository, auditService } = makeService();
      usersRepository.findOne.mockResolvedValue(null);

      const saved = await service.create(
        { name: 'A', username: 'a', password: 'secret123' } as any,
        { id: 1, username: 'admin' } as any,
      );

      expect(saved.password).not.toBe('secret123');
      expect(saved.password).toMatch(/^\$2[aby]\$/);
      expect(saved.mustChangePassword).toBe(true);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'create', subject: 'User' }),
      );
    });

    it('chặn gán super_admin nếu người tạo không phải super_admin', async () => {
      const { service } = makeService();
      await expect(
        service.create(
          { name: 'A', username: 'a', roleIds: [SUPER_ADMIN_ID] } as any,
          { id: 1, username: 'admin', roles: [ADMIN_ID] } as any,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('update', () => {
    const baseUser = () => ({
      id: 2,
      username: 'bob',
      email: 'bob@example.com',
      isActive: true,
      roles: [{ id: ADMIN_ID }],
    });

    it('chặn PATCH có password (phải dùng API đổi mật khẩu riêng)', async () => {
      const { service, usersRepository } = makeService();
      usersRepository.findOne.mockResolvedValue(baseUser());

      await expect(
        service.update(
          2,
          { password: 'x' } as any,
          {
            id: 1,
            username: 'admin',
            roles: [ADMIN_ID],
          } as any,
        ),
      ).rejects.toThrow(/change-password/);
    });

    it('chặn tự khóa tài khoản chính mình', async () => {
      const { service, usersRepository } = makeService();
      usersRepository.findOne.mockResolvedValue(baseUser());

      await expect(
        service.update(
          2,
          { isActive: false } as any,
          {
            id: 2,
            username: 'bob',
            roles: [ADMIN_ID],
          } as any,
        ),
      ).rejects.toThrow(/tự khóa/i);
    });

    it('chặn tự thay đổi vai trò của chính mình', async () => {
      const { service, usersRepository } = makeService();
      usersRepository.findOne.mockResolvedValue(baseUser());

      await expect(
        service.update(
          2,
          { roleIds: [2] } as any,
          {
            id: 2,
            username: 'bob',
            roles: [ADMIN_ID],
          } as any,
        ),
      ).rejects.toThrow(/tự thay đổi vai trò/i);
    });

    it('chặn người không phải super_admin sửa tài khoản super_admin', async () => {
      const { service, usersRepository } = makeService();
      usersRepository.findOne.mockResolvedValue({
        ...baseUser(),
        roles: [{ id: SUPER_ADMIN_ID, name: 'super_admin' }],
      });

      await expect(
        service.update(
          2,
          { name: 'X' } as any,
          {
            id: 5,
            username: 'manager',
            roles: [5],
          } as any,
        ),
      ).rejects.toThrow(/super_admin/);
    });

    it('ném BadRequestException khi roleIds chứa vai trò không tồn tại', async () => {
      const { service, usersRepository, rolesRepository } = makeService();
      usersRepository.findOne.mockResolvedValue(baseUser());
      rolesRepository.findBy.mockResolvedValue([]);

      await expect(
        service.update(
          2,
          { roleIds: [9999] } as any,
          { id: 1, username: 'admin', roles: [ADMIN_ID] } as any,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('thu hồi token khi đổi trạng thái hoạt động', async () => {
      const { service, usersRepository } = makeService();
      usersRepository.findOne.mockResolvedValue(baseUser());

      await service.update(
        2,
        { isActive: false },
        {
          id: 1,
          username: 'admin',
          roles: [ADMIN_ID],
        },
      );

      expect(usersRepository.increment).toHaveBeenCalledWith(
        { id: 2 },
        'tokenVersion',
        1,
      );
    });
  });

  describe('findOne', () => {
    it('ném NotFound nếu không tồn tại', async () => {
      const { service, usersRepository } = makeService();
      usersRepository.findOne.mockResolvedValue(null);

      await expect(service.findOne(123)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('chặn đọc super_admin nếu người gọi không phải super_admin', async () => {
      const { service, usersRepository } = makeService();
      usersRepository.findOne.mockResolvedValue({
        id: 2,
        roles: [{ id: SUPER_ADMIN_ID, name: 'super_admin' }],
      });

      await expect(
        service.findOne(2, { id: 1, roles: [ADMIN_ID] } as any),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });

  describe('remove', () => {
    it('chặn tự xóa chính mình', async () => {
      const { service } = makeService();
      await expect(
        service.remove(2, { id: 2, roles: [ADMIN_ID] } as any),
      ).rejects.toThrow(/tự xóa/i);
    });
  });

  describe('deleted users (chỉ super_admin)', () => {
    it('chặn người không phải super_admin xem danh sách showDeleted=true', async () => {
      const { service, usersRepository } = makeService();
      const selectQb = {
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        withDeleted: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        take: jest.fn().mockReturnThis(),
        skip: jest.fn().mockReturnThis(),
        getManyAndCount: jest.fn(async () => [[], 0]),
      };
      usersRepository.createQueryBuilder.mockReturnValue(selectQb);

      await expect(
        service.findAll({ showDeleted: 'true' }, {
          id: 1,
          username: 'admin',
          roles: [ADMIN_ID],
        } as any),
      ).rejects.toThrow(/super_admin/);
    });

    it('chặn người không phải super_admin khôi phục người dùng đã xóa', async () => {
      const { service } = makeService();
      await expect(
        service.restore(2, {
          id: 1,
          username: 'admin',
          roles: [ADMIN_ID],
        } as any),
      ).rejects.toThrow(/super_admin/);
    });

    it('chặn người không phải super_admin xóa vĩnh viễn người dùng', async () => {
      const { service } = makeService();
      await expect(
        service.hardRemove(2, {
          id: 1,
          username: 'admin',
          roles: [ADMIN_ID],
        } as any),
      ).rejects.toThrow(/super_admin/);
    });
  });

  describe('recordFailedLogin', () => {
    it('tăng bộ đếm atomic và khóa tài khoản khi đạt ngưỡng', async () => {
      const { service, usersRepository, qbUpdate } = makeService();

      await service.recordFailedLogin(2);

      expect(usersRepository.increment).toHaveBeenCalledWith(
        { id: 2 },
        'failedLoginAttempts',
        1,
      );
      expect(qbUpdate.set).toHaveBeenCalledWith(
        expect.objectContaining({
          failedLoginAttempts: 0,
          lockedUntil: expect.any(Date),
        }),
      );
      expect(qbUpdate.where).toHaveBeenCalledWith(
        'id = :id AND failedLoginAttempts >= :max',
        { id: 2, max: 10 },
      );
      expect(qbUpdate.execute).toHaveBeenCalled();
    });
  });
});
