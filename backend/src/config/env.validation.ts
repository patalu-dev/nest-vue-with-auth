import { isProductionEnv } from './environment';

/**
 * Validate biến môi trường khi khởi động (fail-fast thay vì lỗi runtime mơ hồ).
 * Trả về config đã validate để ConfigModule sử dụng.
 */
export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const required = [
    'DB_HOST',
    'DB_PORT',
    'DB_USERNAME',
    'DB_PASSWORD',
    'DB_DATABASE',
    'JWT_SECRET',
    'JWT_REFRESH_SECRET',
  ];
  const missing = required.filter((key) => !config[key]);
  if (missing.length > 0) {
    throw new Error(`Thiếu biến môi trường bắt buộc: ${missing.join(', ')}`);
  }

  const jwtSecret = String(config.JWT_SECRET);
  const jwtRefreshSecret = String(config.JWT_REFRESH_SECRET);
  if (jwtSecret.length < 32) {
    throw new Error('JWT_SECRET phải dài tối thiểu 32 ký tự');
  }
  if (jwtRefreshSecret.length < 32) {
    throw new Error('JWT_REFRESH_SECRET phải dài tối thiểu 32 ký tự');
  }
  if (jwtSecret === jwtRefreshSecret) {
    throw new Error('JWT_SECRET và JWT_REFRESH_SECRET phải khác nhau');
  }

  const dbPort = Number(config.DB_PORT);
  if (!Number.isInteger(dbPort) || dbPort <= 0 || dbPort > 65535) {
    throw new Error('DB_PORT không hợp lệ');
  }

  // Fail-closed: mọi giá trị không phải dev/test đều bị coi là production.
  const isProduction = isProductionEnv(config);

  // Chặn wildcard CORS kể cả dev (credentials + '*' là cấu hình nguy hiểm)
  const corsOrigins =
    typeof config.CORS_ORIGINS === 'string' ? config.CORS_ORIGINS : '';
  if (
    corsOrigins
      .split(',')
      .map((o) => o.trim())
      .includes('*')
  ) {
    throw new Error("CORS_ORIGINS không được chứa '*' khi bật credentials");
  }

  if (isProduction) {
    if (config.COOKIE_SECURE !== 'true') {
      throw new Error(
        'Production yêu cầu COOKIE_SECURE=true (cookie chỉ gửi qua HTTPS)',
      );
    }
    if (!corsOrigins.trim()) {
      throw new Error(
        'Production yêu cầu CORS_ORIGINS (danh sách origin, phân cách bởi dấu phẩy)',
      );
    }
  }

  return config;
}
