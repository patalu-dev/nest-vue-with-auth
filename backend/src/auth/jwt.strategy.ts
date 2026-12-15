import { ExtractJwt, Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { UsersService } from '../users/users.service';
import type {
  JwtPayload,
  JwtUser,
} from './interfaces/authenticated-request.interface';

type RequestWithCookies = Omit<Request, 'cookies'> & {
  cookies?: Record<string, string | undefined>;
};

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private usersService: UsersService,
  ) {
    const jwtSecret = configService.get<string>('JWT_SECRET');
    if (!jwtSecret) {
      throw new Error('JWT_SECRET environment variable is required');
    }
    if (jwtSecret.length < 32) {
      throw new Error(
        'JWT_SECRET must be at least 32 characters long (generate with: openssl rand -base64 48)',
      );
    }

    super({
      jwtFromRequest: ExtractJwt.fromExtractors([
        (request: RequestWithCookies) => {
          let token: string | null = null;
          // Try to get token from cookie first
          if (request && request.cookies) {
            token = request.cookies['access_token'] ?? null;
          }
          // Fallback to Authorization header
          if (!token && request.headers.authorization) {
            token = request.headers.authorization.replace('Bearer ', '');
          }
          return token;
        },
      ]),
      ignoreExpiration: false,
      secretOrKey: jwtSecret,
    });
  }

  async validate(payload: JwtPayload): Promise<JwtUser> {
    const user = await this.usersService.findOne(payload.sub);
    if (!user || !user.isActive) {
      throw new UnauthorizedException(
        'Tài khoản không tồn tại hoặc đã bị khóa',
      );
    }
    if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      throw new UnauthorizedException(
        'Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại',
      );
    }
    // Luôn lấy roles hiện tại từ DB thay vì payload: role bị thu hồi phải mất
    // hiệu lực ngay, không chờ access token hết hạn (IDOR/privilege stale).
    return {
      id: user.id,
      username: user.username,
      roles: (user.roles ?? []).map((r) => r.id),
      mustChangePassword: !!user.mustChangePassword,
    };
  }
}
