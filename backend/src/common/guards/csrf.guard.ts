import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { randomBytes, timingSafeEqual } from 'crypto';
import type { Request } from 'express';

export const CSRF_COOKIE_NAME = 'csrf_token';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function generateCsrfToken(): string {
  return randomBytes(32).toString('hex');
}

function tokensEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

/**
 * Double-submit cookie CSRF protection cho các request làm thay đổi dữ liệu.
 * Bỏ qua khi chưa có session cookie (login) hoặc request không dùng cookie
 * (các request đó sẽ bị JwtAuthGuard xử lý).
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const method = String(request.method || '').toUpperCase();
    if (SAFE_METHODS.has(method)) {
      return true;
    }

    // Login không cần CSRF (chưa có session mới); tránh lỗi khi cookie cũ còn sót.
    if (String(request.path || '').endsWith('/auth/login')) {
      return true;
    }

    const rawCookies: unknown = request.cookies ?? {};
    const cookies = rawCookies as Record<string, string | undefined>;
    const hasSessionCookie = Boolean(
      cookies.access_token || cookies.refresh_token,
    );
    if (!hasSessionCookie) {
      return true;
    }

    const cookieToken = cookies[CSRF_COOKIE_NAME];
    const headerToken = request.headers[CSRF_HEADER_NAME];
    if (
      typeof cookieToken !== 'string' ||
      typeof headerToken !== 'string' ||
      !tokensEqual(cookieToken, headerToken)
    ) {
      throw new ForbiddenException('CSRF token không hợp lệ hoặc bị thiếu');
    }

    return true;
  }
}
