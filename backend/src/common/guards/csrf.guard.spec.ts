import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { CsrfGuard } from './csrf.guard';

const contextFor = (request: any) =>
  ({
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

const guard = new CsrfGuard();

describe('CsrfGuard', () => {
  it.each(['GET', 'HEAD', 'OPTIONS'])('bỏ qua method an toàn %s', (method) => {
    expect(
      guard.canActivate(
        contextFor({ method, path: '/api/users', cookies: {}, headers: {} }),
      ),
    ).toBe(true);
  });

  it('bỏ qua /auth/login dù còn cookie cũ', () => {
    expect(
      guard.canActivate(
        contextFor({
          method: 'POST',
          path: '/api/auth/login',
          cookies: { access_token: 'a', csrf_token: 'x' },
          headers: { 'x-csrf-token': 'y' },
        }),
      ),
    ).toBe(true);
  });

  it('bỏ qua khi chưa có session cookie (request không dùng cookie)', () => {
    expect(
      guard.canActivate(
        contextFor({
          method: 'POST',
          path: '/api/users',
          cookies: {},
          headers: {},
        }),
      ),
    ).toBe(true);
  });

  it.each(['access_token', 'refresh_token'])(
    'chặn khi có %s nhưng thiếu CSRF header',
    (cookieName) => {
      expect(() =>
        guard.canActivate(
          contextFor({
            method: 'POST',
            path: '/api/users',
            cookies: { [cookieName]: 'session', csrf_token: 'token' },
            headers: {},
          }),
        ),
      ).toThrow(ForbiddenException);
    },
  );

  it('chặn khi thiếu CSRF cookie', () => {
    expect(() =>
      guard.canActivate(
        contextFor({
          method: 'PATCH',
          path: '/api/users/1',
          cookies: { access_token: 'session' },
          headers: { 'x-csrf-token': 'token' },
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('chặn khi header khác cookie', () => {
    expect(() =>
      guard.canActivate(
        contextFor({
          method: 'DELETE',
          path: '/api/users/1',
          cookies: { access_token: 'session', csrf_token: 'aaaa' },
          headers: { 'x-csrf-token': 'bbbb' },
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('chặn khi header cùng độ dài nhưng khác nội dung', () => {
    expect(() =>
      guard.canActivate(
        contextFor({
          method: 'POST',
          path: '/api/roles',
          cookies: { access_token: 'session', csrf_token: 'abcd1234' },
          headers: { 'x-csrf-token': 'abcd1235' },
        }),
      ),
    ).toThrow(ForbiddenException);
  });

  it('cho qua khi header khớp cookie', () => {
    expect(
      guard.canActivate(
        contextFor({
          method: 'POST',
          path: '/api/users',
          cookies: { access_token: 'session', csrf_token: 'same-token' },
          headers: { 'x-csrf-token': 'same-token' },
        }),
      ),
    ).toBe(true);
  });
});
