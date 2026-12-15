import { isProductionEnv } from './environment';

describe('isProductionEnv', () => {
  it.each(['production', 'prod', 'staging', '', 'PRODUCTION'])(
    'coi %p là production',
    (value) => {
      expect(isProductionEnv({ NODE_ENV: value })).toBe(true);
    },
  );

  it.each(['development', 'dev', 'local', 'test', 'DEV'])(
    'coi %p là non-production',
    (value) => {
      expect(isProductionEnv({ NODE_ENV: value })).toBe(false);
    },
  );

  it('mặc định là development khi không set NODE_ENV', () => {
    expect(isProductionEnv({})).toBe(false);
  });
});
