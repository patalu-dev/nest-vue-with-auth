import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { User } from '../src/users/entities/user.entity';
import { createTestApp } from './utils/create-test-app';
import { resetDatabase } from './utils/reset-db';
import { seedTestData, TEST_PASSWORD } from './utils/seed-test-data';

/**
 * Khóa tài khoản tạm thời sau nhiều lần sai mật khẩu.
 * Chỉ 3 lần login nên không chạm throttle 5/phút.
 */
describe('Login lockout (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let seed: Awaited<ReturnType<typeof seedTestData>>;

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    await resetDatabase(dataSource);
    seed = await seedTestData(dataSource);
  });

  afterAll(async () => {
    await app?.close();
  });

  const login = (username: string, password: string) =>
    request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ username, password });

  it('lần sai thứ 10 khóa tài khoản 15 phút', async () => {
    const userRepo = dataSource.getRepository(User);
    await userRepo.update(seed.users.user.id, {
      failedLoginAttempts: 9,
      lockedUntil: null,
    });

    await login('user', 'WrongPass1!').expect(401);

    const after = await userRepo.findOneBy({ id: seed.users.user.id });
    expect(after?.failedLoginAttempts).toBe(0);
    expect(after?.lockedUntil).toBeTruthy();
    expect(new Date(after!.lockedUntil!).getTime()).toBeGreaterThan(Date.now());
  });

  it('mật khẩu đúng vẫn bị từ chối khi đang khóa + ghi audit reason=locked', async () => {
    const res = await login('user', TEST_PASSWORD).expect(401);
    expect(String(res.body.message)).toContain('không chính xác');

    const audit = await dataSource.query(
      `SELECT COUNT(*) AS count FROM audit_logs
       WHERE action = 'login' AND success = 0
         AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.reason')) = 'locked'`,
    );
    expect(Number(audit[0].count)).toBeGreaterThanOrEqual(1);
  });

  it('tài khoản bị seed sẵn lockedUntil cũng bị chặn', async () => {
    const res = await login('locked', TEST_PASSWORD).expect(401);
    expect(String(res.body.message)).toContain('không chính xác');
  });
});
