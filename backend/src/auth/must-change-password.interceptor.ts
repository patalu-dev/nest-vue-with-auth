import {
  CallHandler,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { ALLOW_WHEN_MUST_CHANGE_PASSWORD } from './must-change-password.decorator';
import type { AuthenticatedRequest } from './interfaces/authenticated-request.interface';

/**
 * Chặn mọi API cần đăng nhập khi user chưa đổi mật khẩu lần đầu/admin-reset.
 * Chỉ các route được đánh dấu @AllowWhenMustChangePassword() mới đi qua.
 */
@Injectable()
export class MustChangePasswordInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request?.user;

    if (!user?.mustChangePassword) {
      return next.handle();
    }

    const allowed = this.reflector.getAllAndOverride<boolean>(
      ALLOW_WHEN_MUST_CHANGE_PASSWORD,
      [context.getHandler(), context.getClass()],
    );
    if (allowed) {
      return next.handle();
    }

    throw new ForbiddenException(
      'Bạn cần đổi mật khẩu trước khi sử dụng chức năng khác',
    );
  }
}
