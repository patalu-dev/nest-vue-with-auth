import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from './audit.service';

describe('AuditService', () => {
  const SUPER_ADMIN_ROLE_ID = 99;
  const SUPER_ADMIN_USER_ID = 1;
  const ADMIN_ROLE_ID = 2;

  const makeService = () => {
    const auditQb = {
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn(async () => [[], 0]),
    };
    const auditRepository = {
      create: jest.fn((v) => v),
      save: jest.fn(async (v) => v),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn(() => auditQb),
    };
    const rolesRepository = {
      findOne: jest.fn(async ({ where }: any) =>
        where?.name === 'super_admin'
          ? { id: SUPER_ADMIN_ROLE_ID, name: 'super_admin' }
          : null,
      ),
    };
    const userQb = {
      withDeleted: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      getRawMany: jest.fn(async () => [{ id: SUPER_ADMIN_USER_ID }]),
    };
    const usersRepository = {
      createQueryBuilder: jest.fn(() => userQb),
    };

    const service = new AuditService(
      auditRepository as any,
      rolesRepository as any,
      usersRepository as any,
    );

    return {
      service,
      auditRepository,
      auditQb,
      rolesRepository,
      usersRepository,
    };
  };

  describe('log', () => {
    it('ghi audit log thành công và không throw khi repo lỗi', async () => {
      const { service, auditRepository } = makeService();
      await service.log({
        actorId: 1,
        actorUsername: 'alice',
        action: 'login',
        subject: 'Auth',
        targetId: 1,
      });
      expect(auditRepository.save).toHaveBeenCalledTimes(1);

      const errSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      auditRepository.save.mockRejectedValueOnce(new Error('db down'));
      await expect(
        service.log({ action: 'login', subject: 'Auth' }),
      ).resolves.toBeUndefined();
      errSpy.mockRestore();
    });
  });

  describe('findAll', () => {
    it('ẩn log liên quan đến super_admin khi người xem không phải super_admin', async () => {
      const { service, auditQb } = makeService();

      await service.findAll(
        {},
        {
          id: 2,
          username: 'admin',
          roles: [ADMIN_ROLE_ID],
        },
      );

      const whereClauses = auditQb.andWhere.mock.calls.map(([sql]) => sql);
      expect(whereClauses.some((s) => s.includes('log.actorId NOT IN'))).toBe(
        true,
      );
      expect(whereClauses.some((s) => s.includes('log.targetId NOT IN'))).toBe(
        true,
      );
    });

    it('không lọc ẩn log super_admin khi người xem là super_admin', async () => {
      const { service, auditQb } = makeService();

      await service.findAll(
        {},
        {
          id: SUPER_ADMIN_USER_ID,
          username: 'sa',
          roles: [SUPER_ADMIN_ROLE_ID],
        },
      );

      expect(auditQb.andWhere).not.toHaveBeenCalled();
    });

    it('từ chối detailSearch khi thiếu subject', async () => {
      const { service } = makeService();

      await expect(
        service.findAll({ detailSearch: 'abc' }),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('findOne', () => {
    it('chặn non-super_admin xem chi tiết log của super_admin', async () => {
      const { service, auditRepository } = makeService();
      auditRepository.findOne.mockResolvedValue({
        id: 10,
        actorId: SUPER_ADMIN_USER_ID,
        subject: 'Auth',
        targetId: null,
      });

      await expect(
        service.findOne(10, {
          id: 2,
          username: 'admin',
          roles: [ADMIN_ROLE_ID],
        } as any),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('cho phép super_admin xem chi tiết log của super_admin', async () => {
      const { service, auditRepository } = makeService();
      const log = {
        id: 10,
        actorId: SUPER_ADMIN_USER_ID,
        subject: 'Auth',
        targetId: null,
      };
      auditRepository.findOne.mockResolvedValue(log);

      await expect(
        service.findOne(10, {
          id: SUPER_ADMIN_USER_ID,
          username: 'sa',
          roles: [SUPER_ADMIN_ROLE_ID],
        } as any),
      ).resolves.toEqual(log);
    });

    it('ném NotFound khi log không tồn tại', async () => {
      const { service, auditRepository } = makeService();
      auditRepository.findOne.mockResolvedValue(null);

      await expect(service.findOne(999)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
