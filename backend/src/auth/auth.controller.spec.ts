import { ForbiddenException } from '@nestjs/common';
import { AuthController } from './auth.controller';

const makeController = () => {
  const authService = {
    validateUser: jest.fn(),
    login: jest.fn(),
    getProfile: jest.fn(),
    changePassword: jest.fn(),
    refreshTokens: jest.fn(),
    logout: jest.fn(),
    decodeToken: jest.fn(),
  };
  const controller = new AuthController(authService as any);
  const res = { cookie: jest.fn(), clearCookie: jest.fn() };
  return { controller, authService, res };
};

describe('AuthController', () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalCookieSecure = process.env.COOKIE_SECURE;

  afterEach(() => {
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    };
    restore('NODE_ENV', originalNodeEnv);
    restore('COOKIE_SECURE', originalCookieSecure);
    jest.restoreAllMocks();
  });

  describe('login', () => {
    it('set access/refresh cookie httpOnly và csrf cookie đọc được', async () => {
      process.env.COOKIE_SECURE = 'false';
      const { controller, authService, res } = makeController();
      const user = { id: 1, username: 'alice' };
      authService.validateUser.mockResolvedValue(user);
      authService.login.mockResolvedValue({
        access_token: 'access',
        refresh_token: 'refresh',
        user: { id: 1, username: 'alice' },
      });

      const result = await controller.login(
        { username: 'alice', password: 'Password1!' },
        { ip: '127.0.0.1' },
        res as any,
      );

      expect(authService.validateUser).toHaveBeenCalledWith(
        'alice',
        'Password1!',
        '127.0.0.1',
      );

      const accessCall = res.cookie.mock.calls.find(
        ([name]) => name === 'access_token',
      );
      expect(accessCall[2]).toEqual(
        expect.objectContaining({
          httpOnly: true,
          secure: false,
          sameSite: 'lax',
          path: '/',
          maxAge: 15 * 60 * 1000,
        }),
      );

      const csrfCall = res.cookie.mock.calls.find(
        ([name]) => name === 'csrf_token',
      );
      expect(csrfCall[1]).toMatch(/^[0-9a-f]{64}$/);
      expect(csrfCall[2]).toEqual(
        expect.objectContaining({
          httpOnly: false,
          sameSite: 'lax',
          maxAge: 7 * 24 * 60 * 60 * 1000,
        }),
      );

      expect(result.user.username).toBe('alice');
    });

    it('bật Secure cookie khi COOKIE_SECURE=true', async () => {
      process.env.COOKIE_SECURE = 'true';
      const { controller, authService, res } = makeController();
      authService.validateUser.mockResolvedValue({ id: 1 });
      authService.login.mockResolvedValue({
        access_token: 'a',
        refresh_token: 'r',
        user: {},
      });

      await controller.login(
        { username: 'alice', password: 'x' },
        { ip: 'ip' },
        res as any,
      );

      for (const [, , options] of res.cookie.mock.calls) {
        expect(options.secure).toBe(true);
      }
    });
  });

  describe('refreshTokens', () => {
    it('từ chối khi thiếu refresh cookie', async () => {
      const { controller, res } = makeController();

      await expect(
        controller.refreshTokens({ cookies: {} } as any, res as any),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('rotate token và set lại 3 cookie', async () => {
      const { controller, authService, res } = makeController();
      authService.refreshTokens.mockResolvedValue({
        access_token: 'new-access',
        refresh_token: 'new-refresh',
      });

      const result = await controller.refreshTokens(
        { cookies: { refresh_token: 'old' }, ip: 'ip' } as any,
        res as any,
      );

      expect(authService.refreshTokens).toHaveBeenCalledWith('old', 'ip');
      expect(res.cookie).toHaveBeenCalledTimes(3);
      expect(result).toEqual({ success: true });
    });
  });

  describe('changePassword', () => {
    it('cấp lại access/refresh cookie và trả message', async () => {
      process.env.COOKIE_SECURE = 'false';
      const { controller, authService, res } = makeController();
      authService.changePassword.mockResolvedValue({
        access_token: 'a',
        refresh_token: 'r',
        message: 'Đổi mật khẩu thành công',
        user: { id: 1, username: 'alice' },
      });

      const result = await controller.changePassword(
        { user: { id: 1 } } as any,
        { currentPassword: 'old', newPassword: 'NewPass1!' },
        res as any,
      );

      expect(authService.changePassword).toHaveBeenCalledWith(
        1,
        'old',
        'NewPass1!',
        undefined,
      );
      expect(res.cookie).toHaveBeenCalledTimes(3);
      expect(
        res.cookie.mock.calls.some(([name]) => name === 'csrf_token'),
      ).toBe(true);
      expect(result.message).toMatch(/thành công/);
    });
  });

  describe('debug', () => {
    it('chặn ở mọi môi trường bị coi là production (fail-closed)', () => {
      process.env.NODE_ENV = 'staging';
      const { controller } = makeController();

      expect(() =>
        controller.debugToken({ cookies: { access_token: 'x' } } as any),
      ).toThrow(ForbiddenException);
    });

    it('trả payload + thời gian còn lại ở dev', async () => {
      process.env.NODE_ENV = 'development';
      const { controller, authService } = makeController();
      jest.spyOn(Date, 'now').mockReturnValue(1_000_000_000);
      authService.decodeToken.mockReturnValue({
        exp: 1_000_100,
        iat: 999_980,
      });

      const result = controller.debugToken({
        cookies: { access_token: 'token' },
      } as any);

      expect(result).toEqual({
        payload: { exp: 1_000_100, iat: 999_980 },
        serverTime: 1_000_000,
        expiresInSeconds: 100,
        totalLifeTimeSeconds: 120,
      });
    });

    it('báo lỗi khi không tìm thấy token', async () => {
      process.env.NODE_ENV = 'development';
      const { controller } = makeController();

      const result = controller.debugToken({
        cookies: {},
        headers: {},
      } as any);

      expect(result).toEqual({ error: 'No token found' });
    });
  });

  describe('logout', () => {
    it('thu hồi refresh token và xóa cả 3 cookie', async () => {
      process.env.COOKIE_SECURE = 'false';
      const { controller, authService, res } = makeController();
      authService.logout.mockResolvedValue(undefined);

      const result = await controller.logout(
        { cookies: { refresh_token: 'refresh' }, ip: 'ip' } as any,
        res as any,
      );

      expect(authService.logout).toHaveBeenCalledWith('refresh', 'ip');
      expect(res.clearCookie).toHaveBeenCalledTimes(3);
      expect(result.message).toMatch(/Logged out/);
    });
  });
});
