import { validateEnv } from './env.validation';

const baseConfig = () => ({
  NODE_ENV: 'development',
  DB_HOST: 'localhost',
  DB_PORT: '3306',
  DB_USERNAME: 'root',
  DB_PASSWORD: 'secret',
  DB_DATABASE: 'app',
  JWT_SECRET: 'a'.repeat(40),
  JWT_REFRESH_SECRET: 'b'.repeat(40),
  COOKIE_SECURE: 'false',
  CORS_ORIGINS: '',
});

const productionConfig = () => ({
  ...baseConfig(),
  NODE_ENV: 'production',
  COOKIE_SECURE: 'true',
  CORS_ORIGINS: 'https://app.example.com',
});

describe('validateEnv', () => {
  it('chấp nhận cấu hình development hợp lệ và trả lại config', () => {
    const config = baseConfig();
    expect(validateEnv(config)).toBe(config);
  });

  it('báo thiếu toàn bộ biến bắt buộc', () => {
    expect(() => validateEnv({})).toThrow(/Thiếu biến môi trường bắt buộc/);
  });

  it('báo đúng tên biến còn thiếu', () => {
    const config = { ...baseConfig(), DB_PASSWORD: '' };
    expect(() => validateEnv(config)).toThrow(/DB_PASSWORD/);
  });

  it('từ chối JWT_SECRET ngắn hơn 32 ký tự', () => {
    expect(() => validateEnv({ ...baseConfig(), JWT_SECRET: 'short' })).toThrow(
      /JWT_SECRET/,
    );
  });

  it('từ chối JWT_REFRESH_SECRET ngắn hơn 32 ký tự', () => {
    expect(() =>
      validateEnv({ ...baseConfig(), JWT_REFRESH_SECRET: 'short' }),
    ).toThrow(/JWT_REFRESH_SECRET/);
  });

  it('từ chối khi hai JWT secret trùng nhau', () => {
    const secret = 'c'.repeat(40);
    expect(() =>
      validateEnv({
        ...baseConfig(),
        JWT_SECRET: secret,
        JWT_REFRESH_SECRET: secret,
      }),
    ).toThrow(/phải khác nhau/);
  });

  it.each(['abc', '0', '70000', '-1'])(
    'từ chối DB_PORT không hợp lệ: %s',
    (port) => {
      expect(() => validateEnv({ ...baseConfig(), DB_PORT: port })).toThrow(
        /DB_PORT/,
      );
    },
  );

  it('từ chối CORS chứa wildcard kể cả ở dev', () => {
    expect(() =>
      validateEnv({
        ...baseConfig(),
        CORS_ORIGINS: 'https://app.example.com,*',
      }),
    ).toThrow(/CORS_ORIGINS/);
  });

  it('production yêu cầu COOKIE_SECURE=true', () => {
    expect(() =>
      validateEnv({ ...productionConfig(), COOKIE_SECURE: 'false' }),
    ).toThrow(/COOKIE_SECURE/);
  });

  it('production yêu cầu CORS_ORIGINS', () => {
    expect(() =>
      validateEnv({ ...productionConfig(), CORS_ORIGINS: '   ' }),
    ).toThrow(/CORS_ORIGINS/);
  });

  it('chấp nhận cấu hình production đầy đủ', () => {
    expect(validateEnv(productionConfig())).toBeTruthy();
  });

  it.each(['prod', 'staging', 'PRODUCTION', ''])(
    'coi NODE_ENV=%p là production (fail-closed)',
    (nodeEnv) => {
      expect(() =>
        validateEnv({
          ...baseConfig(),
          NODE_ENV: nodeEnv,
          COOKIE_SECURE: 'false',
          CORS_ORIGINS: '',
        }),
      ).toThrow(/Production/);
    },
  );

  it.each(['development', 'dev', 'local', 'test'])(
    'coi NODE_ENV=%p là non-production',
    (nodeEnv) => {
      expect(() =>
        validateEnv({
          ...baseConfig(),
          NODE_ENV: nodeEnv,
          COOKIE_SECURE: 'false',
          CORS_ORIGINS: '',
        }),
      ).not.toThrow();
    },
  );
});
