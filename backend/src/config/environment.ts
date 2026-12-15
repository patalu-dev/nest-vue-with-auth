const NON_PRODUCTION_ENVS = new Set(['development', 'dev', 'local', 'test']);

/**
 * Fail-closed: chỉ các giá trị dev/test rõ ràng mới được coi là non-production.
 * Mọi giá trị khác (kể cả gõ sai như "prod", "staging" hoặc chuỗi rỗng) đều
 * được coi là production để vẫn bật COOKIE_SECURE/CORS/CSP và tắt endpoint debug.
 */
export function isProductionEnv(
  env: { NODE_ENV?: unknown } = process.env,
): boolean {
  const raw = env.NODE_ENV;
  // Fail-closed: giá trị không phải string (cấu hình sai) -> coi là production.
  const value = (
    typeof raw === 'string' ? raw : raw === undefined ? 'development' : ''
  )
    .trim()
    .toLowerCase();
  return !NON_PRODUCTION_ENVS.has(value);
}
