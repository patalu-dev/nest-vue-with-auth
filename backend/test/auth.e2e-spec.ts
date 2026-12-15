import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { User } from '../src/users/entities/user.entity';
import { createTestApp } from './utils/create-test-app';
import { resetDatabase } from './utils/reset-db';
import { seedTestData, TEST_PASSWORD } from './utils/seed-test-data';
import { csrfHeader, loginAs, readCookie } from './utils/auth-agent';

/**
 * Luồng xác thực: thông báo lỗi không lộ user, refresh rotation, phát hiện
 * refresh-token reuse, và chặn user chưa đổi mật khẩu lần đầu.
 *
 * Cố ý giữ đúng 5 lần login để không chạm throttle 5/phút của /auth/login.
 */
describe('Auth flows (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    await resetDatabase(dataSource);
    await seedTestData(dataSource);
  });

  afterAll(async () => {
    await app?.close();
  });

  const login = (username: string, password: string) =>
    request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ username, password });

  it('sai mật khẩu trả 401 với thông báo chung', async () => {
    const res = await login('sa', 'WrongPass1!').expect(401);
    expect(String(res.body.message)).toContain('không chính xác');
    expect(res.headers['set-cookie']).toBeUndefined();
  });

  it('username không tồn tại trả cùng thông báo (không lộ tài khoản)', async () => {
    const res = await login('ghost_user', 'WrongPass1!').expect(401);
    expect(String(res.body.message)).toBe(
      'Tài khoản hoặc mật khẩu không chính xác',
    );
  });

  it('tài khoản bị vô hiệu hóa trả 401 báo khóa', async () => {
    const res = await login('inactive', TEST_PASSWORD).expect(401);
    expect(String(res.body.message)).toContain('đã bị khóa');
  });

  it('refresh xoay token; dùng lại token cũ sẽ thu hồi cả chuỗi', async () => {
    const session = await loginAs(app, 'sa');
    expect(session.accessToken).toBeTruthy();
    expect(session.refreshToken).toBeTruthy();

    // JWT không có jti: hai lần ký trong cùng 1 giây cho ra token giống nhau.
    // Chờ qua mốc giây để chắc chắn token rotation khác token ban đầu.
    await new Promise((resolve) => setTimeout(resolve, 1100));

    // Rotation: refresh token mới được set, token cũ trở thành "đã dùng".
    const rotation = await session.agent
      .post('/api/auth/refresh')
      .set(csrfHeader(session.csrf))
      .expect(201);
    const rotatedCsrf = readCookie(
      rotation.headers['set-cookie'],
      'csrf_token',
    );
    expect(rotatedCsrf).toBeTruthy();
    const rotatedRefresh = readCookie(
      rotation.headers['set-cookie'],
      'refresh_token',
    );
    expect(rotatedRefresh).toBeTruthy();
    expect(rotatedRefresh).not.toBe(session.refreshToken);

    const userRepo = dataSource.getRepository(User);
    const rotated = await userRepo.findOneBy({ username: 'sa' });
    expect(rotated?.refreshToken).toBeTruthy();
    const versionAfterRotate = rotated?.tokenVersion ?? 0;

    // Replay refresh token cũ (kèm CSRF hợp lệ của phiên cũ) -> reuse detection.
    const replay = await request(app.getHttpServer())
      .post('/api/auth/refresh')
      .set(
        'Cookie',
        `access_token=${session.accessToken}; refresh_token=${session.refreshToken}; csrf_token=${session.csrf}`,
      )
      .set(csrfHeader(session.csrf))
      .expect(403);
    expect(String(replay.body.message)).toContain('Access Denied');

    const revoked = await userRepo.findOneBy({ username: 'sa' });
    expect(revoked?.refreshToken).toBeNull();
    expect(revoked?.tokenVersion).toBe(versionAfterRotate + 1);

    const reuseAudit = await dataSource.query(
      `SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'refresh-reuse' AND success = 0`,
    );
    expect(Number(reuseAudit[0].count)).toBeGreaterThanOrEqual(1);

    // Token mới (tv cũ) giờ cũng bị thu hồi theo tokenVersion.
    await session.agent
      .post('/api/auth/refresh')
      .set(csrfHeader(rotatedCsrf!))
      .expect(403);
  });

  it('user chưa đổi mật khẩu chỉ dùng được route được miễn', async () => {
    const session = await loginAs(app, 'must_change');
    expect(session.user.mustChangePassword).toBe(true);

    // @AllowWhenMustChangePassword -> đi qua
    await session.agent.get('/api/auth/profile').expect(200);

    // Có quyền read User (role reader) nhưng interceptor chặn vì chưa đổi pass
    const blocked = await session.agent.get('/api/users').expect(403);
    expect(String(blocked.body.message)).toContain('đổi mật khẩu');
  });
});
