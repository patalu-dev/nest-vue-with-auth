import { SetMetadata } from '@nestjs/common';

export const ALLOW_WHEN_MUST_CHANGE_PASSWORD =
  'allow_when_must_change_password';

/**
 * Cho phép route chạy dù user đang bị buộc đổi mật khẩu
 * (profile, change-password, logout, debug...).
 */
export const AllowWhenMustChangePassword = () =>
  SetMetadata(ALLOW_WHEN_MUST_CHANGE_PASSWORD, true);
