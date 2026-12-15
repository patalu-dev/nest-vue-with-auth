/**
 * Nạp cấu hình cho test e2e/integration TRƯỚC khi AppModule được import.
 *
 * - Ưu tiên biến môi trường đã có (CI/local override) qua .env.test / process.env.
 * - Không ghi đè biến đã tồn tại để có thể trỏ tới MySQL khác khi cần.
 * - Chặn chạy test nhầm vào DB dev/production để tránh xóa dữ liệu thật.
 */
import { config } from 'dotenv';
import { resolve } from 'path';

config({
  path: resolve(__dirname, '../.env.test'),
  override: false,
  quiet: true,
});

const defaults: Record<string, string> = {
  NODE_ENV: 'test',
  DB_HOST: '127.0.0.1',
  DB_PORT: '3307',
  DB_USERNAME: 'root',
  DB_PASSWORD: 'test-root-password',
  DB_DATABASE: 'nest_vue_with_auth_test',
  DB_MIGRATIONS_RUN: 'true',
  JWT_SECRET: 'test-jwt-secret-at-least-32-characters-long-1',
  JWT_REFRESH_SECRET: 'test-refresh-secret-at-least-32-characters-2',
  JWT_EXPIRATION: '15m',
  JWT_REFRESH_EXPIRATION: '7d',
  COOKIE_SECURE: 'false',
  TRUST_PROXY: 'false',
  CORS_ORIGINS: '',
};

for (const [key, value] of Object.entries(defaults)) {
  if (!process.env[key]) {
    process.env[key] = value;
  }
}

const database = String(process.env.DB_DATABASE || '');
const unsafeAllowed = process.env.ALLOW_TEST_DB_UNSAFE === 'true';
if (!unsafeAllowed && !/test/i.test(database)) {
  throw new Error(
    `Từ chối chạy test trên DB "${database}" vì tên không chứa "test". ` +
      'Đặt ALLOW_TEST_DB_UNSAFE=true nếu thực sự muốn chạy trên DB khác.',
  );
}
