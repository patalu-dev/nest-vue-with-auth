import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { UsersService } from './users.service';

describe('UsersService', () => {
  const SUPER_ADMIN_ID = 99;
  const ADMIN_ID = 1;

  const makeService = () => {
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
      createQueryBuilder: jest.fn(),
    };
    const rolesRepository = {
      findOne: jest.fn(async ({ where }: any) =>
        where?.name === 'super_admin'
          ? { id: SUPER_ADMIN_ID, name: 'super_admin' }
          : null,
      ),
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
    return { service, usersRepository, rolesRepository, auditService };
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

    it('chặn user thường sửa thông tin người khác', async () => {
      const { service, usersRepository } = makeService();
      usersRepository.findOne.mockResolvedValue(baseUser());

      await expect(
        service.update(
          2,
          { name: 'X' } as any,
          {
            id: 5,
            username: 'user',
            roles: [5],
          } as any,
        ),
      ).rejects.toThrow(/Chỉ admin/);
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

  describe('recordFailedLogin', () => {
    it('khóa tài khoản 15 phút sau 10 lần sai liên tiếp', async () => {
      const { service, usersRepository } = makeService();
      usersRepository.findOneBy.mockResolvedValue({
        id: 2,
        failedLoginAttempts: 9,
      });

      await service.recordFailedLogin(2);

      const [, payload] = usersRepository.update.mock.calls[0];
      expect(payload.failedLoginAttempts).toBe(0);
      expect(payload.lockedUntil.getTime()).toBeGreaterThan(Date.now());
    });

    it('tăng bộ đếm khi chưa đủ ngưỡng', async () => {
      const { service, usersRepository } = makeService();
      usersRepository.findOneBy.mockResolvedValue({
        id: 2,
        failedLoginAttempts: 3,
      });

      await service.recordFailedLogin(2);

      expect(usersRepository.update).toHaveBeenCalledWith(2, {
        failedLoginAttempts: 4,
      });
    });
  });
});
