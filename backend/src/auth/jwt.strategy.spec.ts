import { UnauthorizedException } from '@nestjs/common';
import { JwtStrategy } from './jwt.strategy';

const SECRET = 'jwt-strategy-secret-at-least-32-characters';

const makeStrategy = () => {
  const configService = { get: jest.fn(() => SECRET) };
  const usersService = { findOne: jest.fn() };
  const strategy = new JwtStrategy(configService as any, usersService as any);
  return { strategy, usersService };
};

describe('JwtStrategy', () => {
  it('từ chối khởi tạo khi thiếu JWT_SECRET', () => {
    expect(
      () => new JwtStrategy({ get: () => undefined } as any, {} as any),
    ).toThrow(/JWT_SECRET/);
  });

  it('từ chối khởi tạo khi JWT_SECRET quá ngắn', () => {
    expect(
      () => new JwtStrategy({ get: () => 'short' } as any, {} as any),
    ).toThrow(/32/);
  });

  it('từ chối khi user không tồn tại', async () => {
    const { strategy, usersService } = makeStrategy();
    usersService.findOne.mockResolvedValue(null);

    await expect(strategy.validate({ sub: 1, tv: 0 })).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('từ chối khi user inactive', async () => {
    const { strategy, usersService } = makeStrategy();
    usersService.findOne.mockResolvedValue({
      id: 1,
      username: 'alice',
      isActive: false,
      tokenVersion: 0,
    });

    await expect(strategy.validate({ sub: 1, tv: 0 })).rejects.toThrow(/khóa/);
  });

  it('từ chối khi tokenVersion trong token khác DB', async () => {
    const { strategy, usersService } = makeStrategy();
    usersService.findOne.mockResolvedValue({
      id: 1,
      username: 'alice',
      isActive: true,
      tokenVersion: 2,
      roles: [],
    });

    await expect(strategy.validate({ sub: 1, tv: 0 })).rejects.toThrow(
      /hết hiệu lực/,
    );
  });

  it('trả payload chuẩn hoá: roles lấy từ DB, không tin token', async () => {
    const { strategy, usersService } = makeStrategy();
    usersService.findOne.mockResolvedValue({
      id: 1,
      username: 'alice',
      isActive: true,
      tokenVersion: 0,
      mustChangePassword: true,
      roles: [{ id: 2 }, { id: 3 }],
    });

    const result = await strategy.validate({
      sub: 1,
      tv: 0,
      roles: [99],
    } as any);

    expect(result).toEqual({
      id: 1,
      username: 'alice',
      roles: [2, 3],
      mustChangePassword: true,
    });
  });
});
