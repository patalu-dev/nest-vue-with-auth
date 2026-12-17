import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { PoliciesGuard } from './policies.guard';

const contextFor = (
  user: any,
  handler: (...args: unknown[]) => unknown = () => undefined,
) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => handler,
    getClass: () => class {},
  }) as unknown as ExecutionContext;

const makeGuard = () => {
  const reflector = { get: jest.fn() };
  const abilityFactory = { createForUser: jest.fn() };
  const guard = new PoliciesGuard(reflector as any, abilityFactory as any);
  return { guard, reflector, abilityFactory };
};

describe('PoliciesGuard', () => {
  it('cho qua khi route không khai báo policy', async () => {
    const { guard, reflector } = makeGuard();
    reflector.get.mockReturnValue(undefined);

    await expect(guard.canActivate(contextFor({ id: 1 }))).resolves.toBe(true);
  });

  it('từ chối khi chưa xác thực', async () => {
    const { guard, reflector } = makeGuard();
    reflector.get.mockReturnValue([{ action: 'read', subject: 'User' }]);

    await expect(guard.canActivate(contextFor(undefined))).rejects.toThrow(
      /Chưa xác thực/,
    );
  });

  it('cho qua khi ability cho phép và không có conditions', async () => {
    const { guard, reflector, abilityFactory } = makeGuard();
    reflector.get.mockReturnValue([{ action: 'read', subject: 'User' }]);
    abilityFactory.createForUser.mockResolvedValue({
      can: jest.fn().mockReturnValue(true),
      rules: [{ action: 'read', subject: 'User' }],
    });

    await expect(guard.canActivate(contextFor({ id: 1 }))).resolves.toBe(true);
  });

  it('từ chối khi ability không cho phép', async () => {
    const { guard, reflector, abilityFactory } = makeGuard();
    reflector.get.mockReturnValue([{ action: 'update', subject: 'Role' }]);
    abilityFactory.createForUser.mockResolvedValue({
      can: jest.fn().mockReturnValue(false),
      rules: [],
    });

    await expect(guard.canActivate(contextFor({ id: 1 }))).rejects.toThrow(
      /không có quyền "update" trên "Role"/,
    );
  });

  it('resolve subject dạng class thành tên entity', async () => {
    class User {}
    const { guard, reflector, abilityFactory } = makeGuard();
    reflector.get.mockReturnValue([{ action: 'read', subject: User }]);
    const can = jest.fn().mockReturnValue(true);
    abilityFactory.createForUser.mockResolvedValue({
      can,
      rules: [{ action: 'read', subject: 'User' }],
    });

    await guard.canActivate(contextFor({ id: 1 }));

    expect(can).toHaveBeenCalledWith('read', 'User');
  });

  it('fail-closed khi rule quyết định có conditions (subject dạng string)', async () => {
    const { guard, reflector, abilityFactory } = makeGuard();
    reflector.get.mockReturnValue([{ action: 'read', subject: 'User' }]);
    abilityFactory.createForUser.mockResolvedValue({
      can: jest.fn().mockReturnValue(true),
      rules: [
        {
          action: 'read',
          subject: 'User',
          conditions: { id: 1 },
        },
      ],
    });

    await expect(guard.canActivate(contextFor({ id: 1 }))).rejects.toThrow(
      /yêu cầu điều kiện/,
    );
  });

  it('cho qua khi conditions null', async () => {
    const { guard, reflector, abilityFactory } = makeGuard();
    reflector.get.mockReturnValue([{ action: 'read', subject: 'User' }]);
    abilityFactory.createForUser.mockResolvedValue({
      can: jest.fn().mockReturnValue(true),
      rules: [{ action: 'read', subject: 'User', conditions: null }],
    });

    await expect(guard.canActivate(contextFor({ id: 1 }))).resolves.toBe(true);
  });

  it('chỉ xét rule khớp action/subject gần nhất', async () => {
    const { guard, reflector, abilityFactory } = makeGuard();
    reflector.get.mockReturnValue([{ action: 'read', subject: 'User' }]);
    abilityFactory.createForUser.mockResolvedValue({
      can: jest.fn().mockReturnValue(true),
      rules: [
        { action: 'read', subject: 'User', conditions: { id: 1 } },
        { action: 'read', subject: 'Role' },
      ],
    });

    // Rule cuối khớp read User vẫn có conditions -> deny
    await expect(guard.canActivate(contextFor({ id: 1 }))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('cho qua khi có ít nhất 1 grant vô điều kiện dù role khác có grant kèm conditions', async () => {
    const { guard, reflector, abilityFactory } = makeGuard();
    reflector.get.mockReturnValue([{ action: 'read', subject: 'User' }]);
    abilityFactory.createForUser.mockResolvedValue({
      can: jest.fn().mockReturnValue(true),
      rules: [
        { action: 'read', subject: 'User' },
        { action: 'read', subject: 'User', conditions: { id: 1 } },
      ],
    });

    await expect(guard.canActivate(contextFor({ id: 1 }))).resolves.toBe(true);
  });

  it('fail-closed khi có rule inverted kèm conditions', async () => {
    const { guard, reflector, abilityFactory } = makeGuard();
    reflector.get.mockReturnValue([{ action: 'read', subject: 'User' }]);
    abilityFactory.createForUser.mockResolvedValue({
      can: jest.fn().mockReturnValue(true),
      rules: [
        { action: 'read', subject: 'User' },
        {
          action: 'read',
          subject: 'User',
          inverted: true,
          conditions: { id: 99 },
        },
      ],
    });

    await expect(guard.canActivate(contextFor({ id: 1 }))).rejects.toThrow(
      ForbiddenException,
    );
  });
});
