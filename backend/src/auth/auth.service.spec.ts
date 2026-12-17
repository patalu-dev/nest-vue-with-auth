jest.mock('bcrypt', () => ({
  compare: jest.fn(),
  hash: jest.fn(),
  genSalt: jest.fn(),
}));

import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { createHash } from 'crypto';
import { AuthService } from './auth.service';

const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');

const bcryptMock = bcrypt as unknown as {
  compare: jest.Mock;
  hash: jest.Mock;
  genSalt: jest.Mock;
};

const JWT_SECRET = 'unit-test-jwt-secret-at-least-32-chars-1';
const JWT_REFRESH_SECRET = 'unit-test-refresh-secret-at-least-32-chars-2';

const makeService = () => {
  const usersService = {
    findByUsername: jest.fn(),
    findOne: jest.fn(),
    recordFailedLogin: jest.fn(),
    resetLoginFailures: jest.fn(),
    updateRefreshToken: jest.fn(),
    updatePassword: jest.fn(),
    bumpTokenVersion: jest.fn(),
  };
  const jwtService = {
    signAsync: jest.fn(async (_payload: any, options: any) =>
      options.secret === JWT_SECRET ? 'access-token' : 'refresh-token',
    ),
    verifyAsync: jest.fn(),
    decode: jest.fn(),
  };
  const configService = {
    get: jest.fn((key: string, defaultValue?: unknown) => {
      if (key === 'JWT_SECRET') return JWT_SECRET;
      if (key === 'JWT_REFRESH_SECRET') return JWT_REFRESH_SECRET;
      return defaultValue;
    }),
  };
  const auditService = { log: jest.fn() };

  const service = new AuthService(
    usersService as any,
    jwtService as any,
    configService as any,
    auditService as any,
  );

  return { service, usersService, jwtService, configService, auditService };
};

const isBcryptHash = (value: string) =>
  typeof value === 'string' &&
  value.length === 60 &&
  /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(value);

describe('AuthService', () => {
  const activeUser = () => ({
    id: 1,
    username: 'alice',
    password: 'stored-hash',
    isActive: true,
    tokenVersion: 0,
    lockedUntil: null as Date | null,
    refreshToken: 'stored-refresh-hash',
    mustChangePassword: false,
    roles: [{ id: 2, name: 'user', permissions: [] }],
  });

  beforeEach(() => {
    jest.clearAllMocks();
    bcryptMock.compare.mockResolvedValue(false);
    bcryptMock.hash.mockResolvedValue('hashed-value');
    bcryptMock.genSalt.mockResolvedValue('salt');
  });

  describe('validateUser', () => {
    it('dùng dummy hash hợp lệ (60 ký tự, cost 10) khi username không tồn tại', async () => {
      const { service, usersService, auditService } = makeService();
      usersService.findByUsername.mockResolvedValue(null);

      await expect(
        service.validateUser('ghost', 'Password1!'),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(bcryptMock.compare).toHaveBeenCalledTimes(1);
      const [, hash] = bcryptMock.compare.mock.calls[0];
      expect(isBcryptHash(hash)).toBe(true);
      expect(hash).toContain('$2b$10$');
      expect(usersService.recordFailedLogin).not.toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          success: false,
          details: { reason: 'invalid-credentials' },
        }),
      );
    });

    it('vẫn chạy bcrypt khi tài khoản đang bị khóa để không lộ username', async () => {
      const { service, usersService } = makeService();
      usersService.findByUsername.mockResolvedValue({
        ...activeUser(),
        lockedUntil: new Date(Date.now() + 60_000),
      });

      await expect(service.validateUser('alice', 'Password1!')).rejects.toThrow(
        /không chính xác/,
      );

      expect(bcryptMock.compare).toHaveBeenCalledTimes(1);
      const [, hash] = bcryptMock.compare.mock.calls[0];
      // Không dùng hash thật của user khi đã khóa
      expect(hash).not.toBe('stored-hash');
      expect(isBcryptHash(hash)).toBe(true);
      expect(usersService.recordFailedLogin).not.toHaveBeenCalled();
    });

    it('sai mật khẩu: so hash thật, tăng bộ đếm và ghi audit', async () => {
      const { service, usersService, auditService } = makeService();
      usersService.findByUsername.mockResolvedValue(activeUser());
      bcryptMock.compare.mockResolvedValue(false);

      await expect(
        service.validateUser('alice', 'wrong'),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(bcryptMock.compare).toHaveBeenCalledWith('wrong', 'stored-hash');
      expect(usersService.recordFailedLogin).toHaveBeenCalledWith(1);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          details: { reason: 'invalid-credentials' },
        }),
      );
    });

    it('tài khoản inactive: trả lỗi chung chống password oracle, không reset bộ đếm', async () => {
      const { service, usersService, auditService } = makeService();
      usersService.findByUsername.mockResolvedValue({
        ...activeUser(),
        isActive: false,
      });
      bcryptMock.compare.mockResolvedValue(true);

      await expect(service.validateUser('alice', 'Password1!')).rejects.toThrow(
        /không chính xác/,
      );

      expect(usersService.resetLoginFailures).not.toHaveBeenCalled();
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ details: { reason: 'inactive' } }),
      );
    });

    it('đăng nhập đúng: reset bộ đếm và không trả password', async () => {
      const { service, usersService } = makeService();
      usersService.findByUsername.mockResolvedValue(activeUser());
      bcryptMock.compare.mockResolvedValue(true);

      const result = await service.validateUser('alice', 'Password1!');

      expect(usersService.resetLoginFailures).toHaveBeenCalledWith(1);
      expect(result).not.toHaveProperty('password');
      expect(result.username).toBe('alice');
    });
  });

  describe('getTokens', () => {
    it('từ chối khi JWT_SECRET thiếu hoặc quá ngắn', async () => {
      const { service, configService } = makeService();
      configService.get.mockImplementation((key: string, def?: unknown) => {
        if (key === 'JWT_SECRET') return 'short';
        if (key === 'JWT_REFRESH_SECRET') return JWT_REFRESH_SECRET;
        return def;
      });

      await expect(service.getTokens(1, 'alice', [])).rejects.toThrow(
        /JWT_SECRET/,
      );
    });

    it('từ chối khi hai secret trùng nhau', async () => {
      const { service, configService } = makeService();
      configService.get.mockImplementation((key: string, def?: unknown) => {
        if (key === 'JWT_SECRET' || key === 'JWT_REFRESH_SECRET') {
          return JWT_SECRET;
        }
        return def;
      });

      await expect(service.getTokens(1, 'alice', [])).rejects.toThrow(
        /must be different/,
      );
    });

    it.each([undefined, 'short'])(
      'từ chối khi JWT_REFRESH_SECRET thiếu hoặc quá ngắn (%p)',
      async (refreshSecret) => {
        const { service, configService } = makeService();
        configService.get.mockImplementation((key: string, def?: unknown) => {
          if (key === 'JWT_SECRET') return JWT_SECRET;
          if (key === 'JWT_REFRESH_SECRET') return refreshSecret;
          return def;
        });

        await expect(service.getTokens(1, 'alice', [])).rejects.toThrow(
          /JWT_REFRESH_SECRET/,
        );
      },
    );

    it('ký access và refresh bằng hai secret riêng', async () => {
      const { service, jwtService } = makeService();

      const tokens = await service.getTokens(1, 'alice', [3], 4);

      expect(tokens).toEqual({
        access_token: 'access-token',
        refresh_token: 'refresh-token',
      });
      expect(jwtService.signAsync).toHaveBeenNthCalledWith(
        1,
        { sub: 1, username: 'alice', roles: [3], tv: 4 },
        expect.objectContaining({
          secret: JWT_SECRET,
          jwtid: expect.any(String),
        }),
      );
      expect(jwtService.signAsync).toHaveBeenNthCalledWith(
        2,
        { sub: 1, username: 'alice', roles: [3], tv: 4 },
        expect.objectContaining({
          secret: JWT_REFRESH_SECRET,
          jwtid: expect.any(String),
        }),
      );
      const accessJti = jwtService.signAsync.mock.calls[0][1].jwtid;
      const refreshJti = jwtService.signAsync.mock.calls[1][1].jwtid;
      expect(accessJti).not.toBe(refreshJti);
    });
  });

  describe('login', () => {
    it('lưu hash refresh token và ghi audit thành công', async () => {
      const { service, usersService, auditService } = makeService();

      const result = await service.login(activeUser(), '127.0.0.1');

      expect(bcryptMock.hash).not.toHaveBeenCalled();
      expect(usersService.updateRefreshToken).toHaveBeenCalledWith(
        1,
        sha256('refresh-token'),
      );
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'login', success: true }),
      );
      expect(result.user).toEqual(
        expect.objectContaining({
          id: 1,
          username: 'alice',
          mustChangePassword: false,
        }),
      );
      expect(result.user).not.toHaveProperty('password');
    });

    it('user không có roles vẫn trả payload roles rỗng', async () => {
      const { service } = makeService();

      const result = await service.login({
        ...activeUser(),
        roles: undefined,
      });

      expect(result.user.roles).toEqual([]);
    });
  });

  describe('refreshTokens', () => {
    const validPayload = { sub: 1, username: 'alice', tv: 0 };

    it('từ chối khi thiếu secret', async () => {
      const { service, configService } = makeService();
      configService.get.mockImplementation((key: string, def?: unknown) =>
        key === 'JWT_REFRESH_SECRET' ? undefined : def,
      );

      await expect(service.refreshTokens('token')).rejects.toThrow(
        /JWT_REFRESH_SECRET/,
      );
    });

    it('từ chối token không verify được', async () => {
      const { service, jwtService } = makeService();
      jwtService.verifyAsync.mockRejectedValue(new Error('expired'));

      await expect(service.refreshTokens('bad')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('từ chối token thiếu sub', async () => {
      const { service, jwtService } = makeService();
      jwtService.verifyAsync.mockResolvedValue({ username: 'alice' });

      await expect(service.refreshTokens('token')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('từ chối khi user không tồn tại hoặc chưa có refresh hash', async () => {
      const { service, jwtService, usersService } = makeService();
      jwtService.verifyAsync.mockResolvedValue(validPayload);
      usersService.findOne.mockResolvedValue(null);

      await expect(service.refreshTokens('token')).rejects.toBeInstanceOf(
        ForbiddenException,
      );

      usersService.findOne.mockResolvedValue({
        ...activeUser(),
        refreshToken: null,
      });
      await expect(service.refreshTokens('token')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('từ chối user inactive', async () => {
      const { service, jwtService, usersService } = makeService();
      jwtService.verifyAsync.mockResolvedValue(validPayload);
      usersService.findOne.mockResolvedValue({
        ...activeUser(),
        isActive: false,
      });

      await expect(service.refreshTokens('token')).rejects.toThrow(/khóa/);
    });

    it('từ chối khi tokenVersion đã thay đổi', async () => {
      const { service, jwtService, usersService } = makeService();
      jwtService.verifyAsync.mockResolvedValue({ ...validPayload, tv: 0 });
      usersService.findOne.mockResolvedValue({
        ...activeUser(),
        tokenVersion: 1,
      });

      await expect(service.refreshTokens('token')).rejects.toThrow(/revoked/);
    });

    it('từ chối khi không truyền refresh token', async () => {
      const { service } = makeService();

      await expect(service.refreshTokens('')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    });

    it('từ chối khi không tìm lại được user đầy đủ để cấp quyền mới', async () => {
      const { service, jwtService, usersService } = makeService();
      jwtService.verifyAsync.mockResolvedValue(validPayload);
      usersService.findOne.mockResolvedValue({
        ...activeUser(),
        refreshToken: sha256('good-token'),
      });
      usersService.findByUsername.mockResolvedValue(null);

      await expect(service.refreshTokens('good-token')).rejects.toThrow(
        /User not found/,
      );
    });

    it('phát hiện refresh token reuse: thu hồi chuỗi và audit', async () => {
      const { service, jwtService, usersService, auditService } = makeService();
      jwtService.verifyAsync.mockResolvedValue(validPayload);
      usersService.findOne.mockResolvedValue({
        ...activeUser(),
        refreshToken: sha256('newer-token'),
      });

      await expect(service.refreshTokens('old-token')).rejects.toThrow(
        /Access Denied/,
      );

      expect(usersService.bumpTokenVersion).toHaveBeenCalledWith(1);
      expect(usersService.updateRefreshToken).toHaveBeenCalledWith(1, null);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'refresh-reuse', success: false }),
      );
    });

    it('không nhầm token rotate có cùng 72 byte đầu (chống bcrypt truncation)', async () => {
      const { service, jwtService, usersService } = makeService();
      const prefix = 'a'.repeat(72);
      const oldToken = `${prefix}-old`;
      const newToken = `${prefix}-new`;
      jwtService.verifyAsync.mockResolvedValue(validPayload);
      usersService.findOne.mockResolvedValue({
        ...activeUser(),
        refreshToken: sha256(newToken),
      });

      await expect(service.refreshTokens(oldToken)).rejects.toThrow(
        /Access Denied/,
      );
      expect(usersService.bumpTokenVersion).toHaveBeenCalledWith(1);
    });

    it('vẫn chấp nhận hash bcrypt cũ để không văng session khi deploy', async () => {
      const { service, jwtService, usersService } = makeService();
      jwtService.verifyAsync.mockResolvedValue(validPayload);
      usersService.findOne.mockResolvedValue({
        ...activeUser(),
        refreshToken: '$2b$10$legacyBcryptHash',
      });
      usersService.findByUsername.mockResolvedValue(activeUser());
      bcryptMock.compare.mockResolvedValue(true);

      await expect(service.refreshTokens('legacy-token')).resolves.toEqual({
        access_token: 'access-token',
        refresh_token: 'refresh-token',
      });
      expect(bcryptMock.compare).toHaveBeenCalledWith(
        'legacy-token',
        '$2b$10$legacyBcryptHash',
      );
    });

    it('rotate token thành công và lấy roles mới nhất từ DB', async () => {
      const { service, jwtService, usersService } = makeService();
      jwtService.verifyAsync.mockResolvedValue(validPayload);
      usersService.findOne.mockResolvedValue({
        ...activeUser(),
        refreshToken: sha256('good-token'),
      });
      usersService.findByUsername.mockResolvedValue({
        ...activeUser(),
        roles: [{ id: 9 }],
      });

      const tokens = await service.refreshTokens('good-token');

      expect(tokens).toEqual({
        access_token: 'access-token',
        refresh_token: 'refresh-token',
      });
      expect(jwtService.signAsync).toHaveBeenCalledWith(
        expect.objectContaining({ roles: [9], tv: 0 }),
        expect.anything(),
      );
      expect(usersService.updateRefreshToken).toHaveBeenCalledWith(
        1,
        sha256('refresh-token'),
      );
    });
  });

  describe('logout', () => {
    it('không làm gì khi không có refresh token', async () => {
      const { service, usersService, jwtService } = makeService();
      await service.logout(undefined);
      expect(jwtService.verifyAsync).not.toHaveBeenCalled();
      expect(usersService.bumpTokenVersion).not.toHaveBeenCalled();
    });

    it('bỏ qua token không hợp lệ', async () => {
      const { service, jwtService, usersService } = makeService();
      jwtService.verifyAsync.mockRejectedValue(new Error('bad'));
      await expect(service.logout('bad')).resolves.toBeUndefined();
      expect(usersService.bumpTokenVersion).not.toHaveBeenCalled();
    });

    it('thu hồi refresh + tăng tokenVersion khi token hợp lệ', async () => {
      const { service, jwtService, usersService, auditService } = makeService();
      jwtService.verifyAsync.mockResolvedValue({ sub: 1, username: 'alice' });

      await service.logout('good');

      expect(usersService.updateRefreshToken).toHaveBeenCalledWith(1, null);
      expect(usersService.bumpTokenVersion).toHaveBeenCalledWith(1);
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'logout' }),
      );
    });
  });

  describe('changePassword', () => {
    it('từ chối khi user không tồn tại', async () => {
      const { service, usersService } = makeService();
      usersService.findOne.mockResolvedValue(null);

      await expect(
        service.changePassword(1, 'old', 'NewPass1!'),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('từ chối khi user inactive', async () => {
      const { service, usersService } = makeService();
      usersService.findOne.mockResolvedValue({
        ...activeUser(),
        isActive: false,
      });

      await expect(
        service.changePassword(1, 'old', 'NewPass1!'),
      ).rejects.toThrow(/khóa/);
    });

    it('từ chối khi mật khẩu hiện tại sai', async () => {
      const { service, usersService } = makeService();
      usersService.findOne.mockResolvedValue(activeUser());
      bcryptMock.compare.mockResolvedValue(false);

      await expect(
        service.changePassword(1, 'wrong', 'NewPass1!'),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('từ chối khi mật khẩu mới trùng mật khẩu cũ', async () => {
      const { service, usersService } = makeService();
      usersService.findOne.mockResolvedValue(activeUser());
      bcryptMock.compare.mockResolvedValue(true);

      await expect(
        service.changePassword(1, 'SamePass1!', 'SamePass1!'),
      ).rejects.toThrow(/khác mật khẩu hiện tại/);
    });

    it('báo lỗi nếu không load lại được user sau khi đổi mật khẩu', async () => {
      const { service, usersService } = makeService();
      usersService.findOne.mockResolvedValue(activeUser());
      usersService.findByUsername.mockResolvedValue(null);
      bcryptMock.compare.mockResolvedValue(true);

      await expect(
        service.changePassword(1, 'OldPass1!', 'NewPass1!'),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it('đổi thành công: cập nhật hash, rotate token, audit', async () => {
      const { service, usersService, auditService } = makeService();
      usersService.findOne.mockResolvedValue(activeUser());
      usersService.findByUsername.mockResolvedValue(activeUser());
      bcryptMock.compare.mockResolvedValue(true);

      const result = await service.changePassword(1, 'OldPass1!', 'NewPass1!');

      expect(usersService.updatePassword).toHaveBeenCalledWith(
        1,
        'NewPass1!',
        false,
      );
      expect(usersService.updateRefreshToken).toHaveBeenCalledWith(
        1,
        sha256('refresh-token'),
      );
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'change-password' }),
      );
      expect(result.message).toMatch(/thành công/);
      expect(result.user).not.toHaveProperty('password');
    });
  });

  describe('decodeToken', () => {
    it('uỷ quyền cho JwtService.decode', () => {
      const { service, jwtService } = makeService();
      jwtService.decode.mockReturnValue({ sub: 1 });

      expect(service.decodeToken('token')).toEqual({ sub: 1 });
      expect(jwtService.decode).toHaveBeenCalledWith('token');
    });
  });
});
