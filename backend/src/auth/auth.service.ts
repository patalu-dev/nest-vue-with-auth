import {
  Injectable,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { UsersService } from '../users/users.service';
import { JwtService, type JwtSignOptions } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { createHash, randomUUID, timingSafeEqual } from 'crypto';
import { AuditService } from '../audit/audit.service';
import { User } from '../users/entities/user.entity';
import type {
  DecodedJwtPayload,
  JwtPayload,
} from './interfaces/authenticated-request.interface';

// Hash bcrypt hợp lệ 60 ký tự, cost 10 (cùng cost với mật khẩu thật trong DB).
// Dùng cho nhánh username không tồn tại để bcrypt.compare vẫn chạy đủ thời gian,
// tránh lộ username qua timing attack.
const DUMMY_HASH =
  '$2b$10$XXzgpcUbJWM0F2n/CGESuOm.or3Wun.3FmTQzII88z2Y2tPugOH4i';

/** User đã bỏ password + method của entity trước khi trả ra ngoài. */
type UserWithoutPassword = Omit<
  User,
  'password' | 'setCreatedAt' | 'setUpdatedAt'
>;

@Injectable()
export class AuthService {
  constructor(
    private usersService: UsersService,
    private jwtService: JwtService,
    private configService: ConfigService,
    private readonly auditService: AuditService,
  ) {}

  async validateUser(
    username: string,
    pass: string,
    ip?: string,
  ): Promise<UserWithoutPassword> {
    const user = await this.usersService.findByUsername(username);

    // Tài khoản đang tạm khóa do sai mật khẩu nhiều lần
    if (
      user?.lockedUntil &&
      new Date(user.lockedUntil).getTime() > Date.now()
    ) {
      // Vẫn chạy bcrypt để không lộ trạng thái khóa (và username) qua timing.
      await bcrypt.compare(pass ?? '', DUMMY_HASH).catch(() => false);
      await this.auditService.log({
        actorUsername: username,
        action: 'login',
        subject: 'Auth',
        success: false,
        ip,
        details: { reason: 'locked' },
      });
      throw new UnauthorizedException(
        'Tài khoản hoặc mật khẩu không chính xác',
      );
    }

    // Dummy compare để thời gian phản hồi không lộ user tồn tại hay không
    const hashToCompare = user ? user.password : DUMMY_HASH;
    const passOk = await bcrypt
      .compare(pass ?? '', hashToCompare)
      .catch(() => false);

    if (!user || !passOk) {
      if (user) await this.usersService.recordFailedLogin(user.id);
      await this.auditService.log({
        actorId: user?.id,
        actorUsername: username,
        action: 'login',
        subject: 'Auth',
        success: false,
        ip,
        details: { reason: 'invalid-credentials' },
      });
      throw new UnauthorizedException(
        'Tài khoản hoặc mật khẩu không chính xác',
      );
    }

    if (!user.isActive) {
      await this.auditService.log({
        actorId: user.id,
        actorUsername: user.username,
        action: 'login',
        subject: 'Auth',
        success: false,
        ip,
        details: { reason: 'inactive' },
      });
      // Dùng chung thông báo lỗi để tránh password oracle trên tài khoản bị khóa
      throw new UnauthorizedException(
        'Tài khoản hoặc mật khẩu không chính xác',
      );
    }

    await this.usersService.resetLoginFailures(user.id);

    const { password: _password, ...result } = user;
    return result;
  }

  async getTokens(
    userId: number,
    username: string,
    roleIds: number[],
    tokenVersion = 0,
  ) {
    const payload = {
      sub: userId,
      username,
      roles: roleIds,
      tv: tokenVersion,
    };

    const jwtSecret = this.configService.get<string>('JWT_SECRET');
    const jwtRefreshSecret =
      this.configService.get<string>('JWT_REFRESH_SECRET');

    if (!jwtSecret) {
      throw new Error('JWT_SECRET environment variable is required');
    }
    if (jwtSecret.length < 32) {
      throw new Error('JWT_SECRET must be at least 32 characters long');
    }
    if (!jwtRefreshSecret) {
      throw new Error('JWT_REFRESH_SECRET environment variable is required');
    }
    if (jwtRefreshSecret.length < 32) {
      throw new Error('JWT_REFRESH_SECRET must be at least 32 characters long');
    }
    if (jwtSecret === jwtRefreshSecret) {
      throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must be different');
    }

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(payload, {
        secret: jwtSecret,
        jwtid: randomUUID(),
        expiresIn: this.configService.get<string>(
          'JWT_EXPIRATION',
          '15m',
        ) as JwtSignOptions['expiresIn'],
      }),
      this.jwtService.signAsync(payload, {
        secret: jwtRefreshSecret,
        jwtid: randomUUID(),
        expiresIn: this.configService.get<string>(
          'JWT_REFRESH_EXPIRATION',
          '7d',
        ) as JwtSignOptions['expiresIn'],
      }),
    ]);

    return {
      access_token: accessToken,
      refresh_token: refreshToken,
    };
  }

  async updateRefreshTokenHash(userId: number, refreshToken: string | null) {
    // SHA-256 thay vì bcrypt: JWT refresh token dài >72 byte nên bcrypt sẽ cắt
    // cụt, khiến các token rotate trong cùng user có chung prefix khớp nhau và
    // vô hiệu hóa việc phát hiện reuse.
    await this.usersService.updateRefreshToken(
      userId,
      refreshToken ? this.hashRefreshToken(refreshToken) : null,
    );
  }

  private hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  /**
   * So khớp refresh token đã lưu. Hỗ trợ cả hash bcrypt cũ (trước khi chuyển
   * sang SHA-256) để không đăng xuất toàn bộ session đang hoạt động khi deploy.
   */
  private async refreshTokenMatches(
    stored: string,
    presented: string,
  ): Promise<boolean> {
    if (stored.startsWith('$2')) {
      return bcrypt.compare(presented, stored).catch(() => false);
    }
    const expected = Buffer.from(stored, 'utf8');
    const actual = Buffer.from(this.hashRefreshToken(presented), 'utf8');
    return (
      expected.length === actual.length && timingSafeEqual(expected, actual)
    );
  }

  async login(user: UserWithoutPassword, ip?: string) {
    const roleIds = user.roles ? user.roles.map((r) => r.id) : [];
    const tv = user.tokenVersion ?? 0;

    const tokens = await this.getTokens(user.id, user.username, roleIds, tv);
    await this.updateRefreshTokenHash(user.id, tokens.refresh_token);

    await this.auditService.log({
      actorId: user.id,
      actorUsername: user.username,
      action: 'login',
      subject: 'Auth',
      ip,
      success: true,
    });

    return {
      ...tokens,
      user: this.toUserPayload(user),
    };
  }

  async getProfile(username: string) {
    const user = await this.usersService.findByUsername(username);
    if (!user || !user.isActive) {
      throw new UnauthorizedException(
        'Tài khoản không tồn tại hoặc đã bị khóa',
      );
    }
    const { password: _password, ...withoutPassword } = user;
    return this.toUserPayload(withoutPassword);
  }

  private toUserPayload(user: UserWithoutPassword) {
    return {
      id: user.id,
      username: user.username,
      name: user.name,
      mustChangePassword: !!user.mustChangePassword,
      roles: user.roles
        ? user.roles.map((r) => ({
            id: r.id,
            name: r.name,
            permissions: r.permissions
              ? r.permissions.map((p) => ({
                  action: p.action,
                  subject: p.subject,
                  inverted: p.inverted,
                  conditions: p.conditions,
                }))
              : [],
          }))
        : [],
    };
  }

  async refreshTokens(refreshToken: string, ip?: string) {
    const jwtRefreshSecret =
      this.configService.get<string>('JWT_REFRESH_SECRET');
    if (!jwtRefreshSecret) {
      throw new Error('JWT_REFRESH_SECRET environment variable is required');
    }
    if (jwtRefreshSecret.length < 32) {
      throw new Error('JWT_REFRESH_SECRET must be at least 32 characters long');
    }
    if (!refreshToken) {
      throw new ForbiddenException('Refresh Token is missing');
    }

    let payload: JwtPayload;
    try {
      // 1. Xác thực token + bind userId từ payload đã verify, không tin body client
      payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
        secret: jwtRefreshSecret,
      });
    } catch {
      throw new ForbiddenException('Refresh Token is invalid or expired');
    }

    const userId = payload?.sub;
    if (!userId) {
      throw new ForbiddenException('Refresh Token is invalid or expired');
    }

    const user = await this.usersService.findOne(userId);
    if (!user || !user.refreshToken) {
      throw new ForbiddenException('Access Denied');
    }
    if (!user.isActive) {
      throw new ForbiddenException('Tài khoản đã bị khóa');
    }
    // Refresh cũ sau logout/đổi pass (tokenVersion đã tăng) thì loại ngay
    if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      throw new ForbiddenException('Refresh Token is revoked');
    }

    const refreshTokenMatches = await this.refreshTokenMatches(
      user.refreshToken,
      refreshToken,
    );
    if (!refreshTokenMatches) {
      // Reuse token cũ (rotation đã đổi hash) -> revoke cả chuỗi để chống replay
      await this.usersService.bumpTokenVersion(user.id);
      await this.updateRefreshTokenHash(user.id, null);
      await this.auditService.log({
        actorId: user.id,
        actorUsername: user.username,
        action: 'refresh-reuse',
        subject: 'Auth',
        success: false,
        ip,
      });
      throw new ForbiddenException('Access Denied');
    }

    // Lấy lại roles đầy đủ
    const fullUser = await this.usersService.findByUsername(user.username);
    if (!fullUser) {
      throw new ForbiddenException('User not found');
    }
    const roleIds = fullUser.roles ? fullUser.roles.map((r) => r.id) : [];

    const tokens = await this.getTokens(
      user.id,
      user.username,
      roleIds,
      user.tokenVersion ?? 0,
    );
    await this.updateRefreshTokenHash(user.id, tokens.refresh_token);

    return tokens;
  }

  decodeToken(token: string): DecodedJwtPayload {
    return this.jwtService.decode<DecodedJwtPayload>(token);
  }

  async logout(refreshToken?: string, ip?: string) {
    if (!refreshToken) return;
    const jwtRefreshSecret =
      this.configService.get<string>('JWT_REFRESH_SECRET');
    if (!jwtRefreshSecret) return;
    try {
      // Verify refresh token thay vì phụ thuộc access token: access token có thể
      // đã hết hạn nhưng refresh token vẫn còn sống -> phải thu hồi được.
      const payload = await this.jwtService.verifyAsync<JwtPayload>(
        refreshToken,
        {
          secret: jwtRefreshSecret,
        },
      );
      if (payload.sub) {
        await this.updateRefreshTokenHash(payload.sub, null);
        await this.usersService.bumpTokenVersion(payload.sub);
        await this.auditService.log({
          actorId: payload.sub,
          actorUsername: payload.username,
          action: 'logout',
          subject: 'Auth',
          ip,
          success: true,
        });
      }
    } catch {
      // Token hết hạn/không hợp lệ: không có session nào để thu hồi
    }
  }

  async changePassword(
    userId: number,
    currentPassword: string,
    newPassword: string,
    ip?: string,
  ) {
    const user = await this.usersService.findOne(userId);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }
    if (!user.isActive) {
      throw new UnauthorizedException('Tài khoản của bạn đã bị khóa');
    }

    const isCurrentPasswordValid = await bcrypt.compare(
      currentPassword,
      user.password,
    );
    if (!isCurrentPasswordValid) {
      throw new BadRequestException('Mật khẩu hiện tại không chính xác');
    }

    if (currentPassword === newPassword) {
      throw new BadRequestException('Mật khẩu mới phải khác mật khẩu hiện tại');
    }

    await this.usersService.updatePassword(userId, newPassword, false);

    // Đổi mật khẩu xong: thu hồi mọi session cũ (tokenVersion vừa tăng) nhưng
    // cấp lại token mới cho chính session hiện tại để user không bị văng ra.
    const freshUser = await this.usersService.findByUsername(user.username);
    if (!freshUser) {
      throw new UnauthorizedException('User not found');
    }
    const roleIds = freshUser.roles ? freshUser.roles.map((r) => r.id) : [];
    const tokens = await this.getTokens(
      userId,
      freshUser.username,
      roleIds,
      freshUser.tokenVersion ?? 0,
    );
    await this.updateRefreshTokenHash(userId, tokens.refresh_token);

    await this.auditService.log({
      actorId: userId,
      actorUsername: user.username,
      action: 'change-password',
      subject: 'Auth',
      ip,
      success: true,
    });
    return {
      ...tokens,
      message: 'Đổi mật khẩu thành công',
      user: this.toUserPayload(freshUser),
    };
  }
}
