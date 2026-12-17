import {
  Controller,
  Post,
  Body,
  Get,
  UseGuards,
  Request,
  Res,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { AllowWhenMustChangePassword } from './must-change-password.decorator';
import {
  CSRF_COOKIE_NAME,
  generateCsrfToken,
} from '../common/guards/csrf.guard';
import { isProductionEnv } from '../config/environment';
import type { AuthenticatedRequest } from './interfaces/authenticated-request.interface';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  private get isSecureCookie(): boolean {
    return process.env.COOKIE_SECURE === 'true';
  }

  private cookieOptions(maxAge: number) {
    return {
      httpOnly: true,
      secure: this.isSecureCookie,
      sameSite: 'lax' as const,
      path: '/',
      maxAge,
    };
  }

  private csrfCookieOptions(maxAge: number) {
    return {
      // Không httpOnly: FE cần đọc để gửi header X-CSRF-Token (double submit)
      httpOnly: false,
      secure: this.isSecureCookie,
      sameSite: 'lax' as const,
      path: '/',
      maxAge,
    };
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } }) // 5 login attempts per minute
  @Post('login')
  async login(
    @Body() body: LoginDto,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const user = await this.authService.validateUser(
      body.username,
      body.password,
      req.ip,
    );
    const tokens = await this.authService.login(user, req.ip);

    // Set httpOnly cookies
    res.cookie(
      'access_token',
      tokens.access_token,
      this.cookieOptions(15 * 60 * 1000),
    );

    res.cookie(
      'refresh_token',
      tokens.refresh_token,
      this.cookieOptions(7 * 24 * 60 * 60 * 1000),
    );
    res.cookie(
      CSRF_COOKIE_NAME,
      generateCsrfToken(),
      this.csrfCookieOptions(7 * 24 * 60 * 60 * 1000),
    );

    return { user: tokens.user };
  }

  @UseGuards(JwtAuthGuard)
  @AllowWhenMustChangePassword()
  @Get('profile')
  getProfile(@Request() req: AuthenticatedRequest) {
    return this.authService.getProfile(req.user.username);
  }

  @UseGuards(JwtAuthGuard)
  @AllowWhenMustChangePassword()
  @Throttle({ default: { limit: 5, ttl: 60000 } }) // chống dò currentPassword khi máy bỏ quên / XSS
  @Post('change-password')
  async changePassword(
    @Request() req: AuthenticatedRequest,
    @Body() body: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.changePassword(
      req.user.id,
      body.currentPassword,
      body.newPassword,
      req.ip,
    );

    // Cấp lại token cho session hiện tại sau khi rotate (session cũ đã bị thu hồi)
    res.cookie(
      'access_token',
      result.access_token,
      this.cookieOptions(15 * 60 * 1000),
    );
    res.cookie(
      'refresh_token',
      result.refresh_token,
      this.cookieOptions(7 * 24 * 60 * 60 * 1000),
    );
    res.cookie(
      CSRF_COOKIE_NAME,
      generateCsrfToken(),
      this.csrfCookieOptions(7 * 24 * 60 * 60 * 1000),
    );

    return { message: result.message, user: result.user };
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('refresh')
  async refreshTokens(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const refreshToken = req.cookies?.refresh_token;
    if (!refreshToken) {
      throw new ForbiddenException('Refresh Token is missing');
    }
    // userId lấy từ payload token đã verify trong service, không tin body client
    const tokens = await this.authService.refreshTokens(refreshToken, req.ip);

    // Update httpOnly cookies
    res.cookie(
      'access_token',
      tokens.access_token,
      this.cookieOptions(15 * 60 * 1000),
    );

    res.cookie(
      'refresh_token',
      tokens.refresh_token,
      this.cookieOptions(7 * 24 * 60 * 60 * 1000),
    );
    res.cookie(
      CSRF_COOKIE_NAME,
      generateCsrfToken(),
      this.csrfCookieOptions(7 * 24 * 60 * 60 * 1000),
    );

    return { success: true };
  }

  @AllowWhenMustChangePassword()
  @Post('logout')
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Không yêu cầu access token còn hạn: nếu access hết hạn mà refresh còn sống
    // thì vẫn phải thu hồi được refresh token trong DB.
    await this.authService.logout(req.cookies?.refresh_token, req.ip);

    // Clear cookies với cùng options lúc set để browser xóa được
    const clearOpts = {
      httpOnly: true,
      secure: this.isSecureCookie,
      sameSite: 'lax' as const,
      path: '/',
    };
    res.clearCookie('access_token', clearOpts);
    res.clearCookie('refresh_token', clearOpts);
    res.clearCookie(CSRF_COOKIE_NAME, { ...clearOpts, httpOnly: false });

    return { message: 'Logged out successfully' };
  }

  @UseGuards(JwtAuthGuard)
  @AllowWhenMustChangePassword()
  @Get('debug')
  debugToken(@Request() req: AuthenticatedRequest) {
    if (isProductionEnv()) {
      throw new ForbiddenException('Not available in production');
    }
    const token =
      req.cookies.access_token || req.headers.authorization?.split(' ')[1];
    if (!token) {
      return { error: 'No token found' };
    }
    const decoded = this.authService.decodeToken(token);
    if (!decoded) {
      return { error: 'Invalid token' };
    }
    const now = Math.floor(Date.now() / 1000);
    return {
      payload: decoded,
      serverTime: now,
      expiresInSeconds: decoded.exp - now,
      totalLifeTimeSeconds: decoded.exp - decoded.iat,
    };
  }
}
