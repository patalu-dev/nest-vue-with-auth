import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { of } from 'rxjs';
import { ALLOW_WHEN_MUST_CHANGE_PASSWORD } from './must-change-password.decorator';
import { MustChangePasswordInterceptor } from './must-change-password.interceptor';

const contextFor = (user: any) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
    getHandler: () => () => undefined,
    getClass: () => class {},
  }) as unknown as ExecutionContext;

const makeInterceptor = () => {
  const reflector = { getAllAndOverride: jest.fn() };
  const interceptor = new MustChangePasswordInterceptor(reflector as any);
  const next = { handle: jest.fn(() => of('ok')) };
  return { interceptor, reflector, next };
};

describe('MustChangePasswordInterceptor', () => {
  it('cho qua khi không có user', () => {
    const { interceptor, next } = makeInterceptor();
    interceptor.intercept(contextFor(undefined), next as any);
    expect(next.handle).toHaveBeenCalled();
  });

  it('cho qua khi user không bị buộc đổi mật khẩu', () => {
    const { interceptor, next } = makeInterceptor();
    interceptor.intercept(
      contextFor({ id: 1, mustChangePassword: false }),
      next as any,
    );
    expect(next.handle).toHaveBeenCalled();
  });

  it('chặn khi mustChangePassword=true và route không được miễn', () => {
    const { interceptor, reflector, next } = makeInterceptor();
    reflector.getAllAndOverride.mockReturnValue(false);

    expect(() =>
      interceptor.intercept(
        contextFor({ id: 1, mustChangePassword: true }),
        next as any,
      ),
    ).toThrow(ForbiddenException);
    expect(next.handle).not.toHaveBeenCalled();
  });

  it('cho qua route được đánh dấu AllowWhenMustChangePassword', () => {
    const { interceptor, reflector, next } = makeInterceptor();
    reflector.getAllAndOverride.mockReturnValue(true);

    interceptor.intercept(
      contextFor({ id: 1, mustChangePassword: true }),
      next as any,
    );

    expect(reflector.getAllAndOverride).toHaveBeenCalledWith(
      ALLOW_WHEN_MUST_CHANGE_PASSWORD,
      expect.any(Array),
    );
    expect(next.handle).toHaveBeenCalled();
  });
});
