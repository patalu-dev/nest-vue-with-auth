import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp } from './utils/create-test-app';
import { resetDatabase } from './utils/reset-db';
import { seedTestData } from './utils/seed-test-data';
import { csrfHeader, loginAs } from './utils/auth-agent';

/**
 * Smoke test hạ tầng test: app bootstrap, DB test, seed, cookie + CSRF.
 * Chỉ dùng tối đa 4 lần login để không chạm rate limit 5/phút của /auth/login.
 */
describe('API smoke (e2e)', () => {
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

  it('GET /api trả Hello World', async () => {
    await request(app.getHttpServer())
      .get('/api')
      .expect(200)
      .expect('Hello World!');
  });

  it('từ chối profile khi chưa đăng nhập', async () => {
    await request(app.getHttpServer()).get('/api/auth/profile').expect(401);
  });

  it('đăng nhập đúng cấp cookie + CSRF, profile và debug hoạt động', async () => {
    const { agent, csrf, user } = await loginAs(app, 'sa');
    expect(user.username).toBe('sa');
    expect(csrf).toHaveLength(64);

    const profile = await agent.get('/api/auth/profile').expect(200);
    expect(profile.body.username).toBe('sa');

    const debug = await agent.get('/api/auth/debug').expect(200);
    expect(debug.body.payload.username).toBe('sa');

    // Thiếu CSRF header trên request ghi -> bị chặn bởi CsrfGuard
    const csrfBlocked = await agent
      .patch(`/api/users/${seed.users.sa.id}`)
      .send({ name: 'x' })
      .expect(403);
    expect(String(csrfBlocked.body.message)).toContain('CSRF');
  });

  it('admin bị deny-overrides chặn sửa Role dù có manage all', async () => {
    const { agent, csrf } = await loginAs(app, 'admin');

    const res = await agent
      .patch(`/api/roles/${seed.roles.admin.id}`)
      .set(csrfHeader(csrf))
      .send({ description: 'should-be-denied' })
      .expect(403);
    expect(String(res.body.message)).toContain('không có quyền');
  });

  it('read_user xem được danh sách, user thường bị 403', async () => {
    const reader = await loginAs(app, 'read_user');
    await reader.agent.get('/api/users').expect(200);

    const normal = await loginAs(app, 'user');
    await normal.agent.get('/api/users').expect(403);
  });
});
