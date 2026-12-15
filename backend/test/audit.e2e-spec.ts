import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp } from './utils/create-test-app';
import { resetDatabase } from './utils/reset-db';
import { seedTestData } from './utils/seed-test-data';
import { csrfHeader, loginAs } from './utils/auth-agent';

/**
 * Audit log: ghi nhận hành động, lọc theo action/subject/success/details,
 * export và kiểm soát quyền read all.
 */
describe('Audit logs (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let seed: Awaited<ReturnType<typeof seedTestData>>;
  let sa: Awaited<ReturnType<typeof loginAs>>;

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    await resetDatabase(dataSource);
    seed = await seedTestData(dataSource);

    sa = await loginAs(app, 'sa');

    // Tạo thêm log 'update' và log đăng nhập thất bại để test filter.
    await sa.agent
      .patch(`/api/users/${seed.users.user.id}`)
      .set(csrfHeader(sa.csrf))
      .send({ name: 'Audit Target' })
      .expect(200);

    await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ username: 'ghost_probe', password: 'WrongPass1!' })
      .expect(401);
  });

  afterAll(async () => {
    await app?.close();
  });

  it('super_admin xem được danh sách audit', async () => {
    const res = await sa.agent.get('/api/audit-logs').expect(200);
    expect(res.body.total).toBeGreaterThan(0);
    expect(res.body.limit).toBe(20);
    expect(res.body.items.length).toBeGreaterThan(0);
  });

  it('lọc theo action + success', async () => {
    const res = await sa.agent
      .get('/api/audit-logs')
      .query({ action: 'login', success: 'true' })
      .expect(200);

    expect(res.body.total).toBeGreaterThanOrEqual(1);
    for (const log of res.body.items) {
      expect(log.action).toBe('login');
      expect(log.success).toBe(true);
    }
  });

  it('tìm theo từ khóa actor/action/subject/target', async () => {
    const res = await sa.agent
      .get('/api/audit-logs')
      .query({ search: 'sa' })
      .expect(200);
    expect(res.body.total).toBeGreaterThanOrEqual(1);
  });

  it('tìm trong details theo allowlist của subject', async () => {
    const res = await sa.agent
      .get('/api/audit-logs')
      .query({ subject: 'Auth', detailSearch: 'invalid-credentials' })
      .expect(200);
    expect(res.body.total).toBeGreaterThanOrEqual(1);
    expect(
      res.body.items.some(
        (log: any) =>
          log.details?.reason === 'invalid-credentials' &&
          log.actorUsername === 'ghost_probe',
      ),
    ).toBe(true);
  });

  it('từ chối detailSearch khi thiếu subject hoặc subject không hỗ trợ', async () => {
    const noSubject = await sa.agent
      .get('/api/audit-logs')
      .query({ detailSearch: 'x' })
      .expect(400);
    expect(String(noSubject.body.message)).toContain('subject');

    const badSubject = await sa.agent
      .get('/api/audit-logs')
      .query({ detailSearch: 'x', subject: 'Unknown' })
      .expect(400);
    expect(String(badSubject.body.message)).toContain('không hỗ trợ');
  });

  it('giới hạn limit tối đa 100', async () => {
    const res = await sa.agent
      .get('/api/audit-logs')
      .query({ limit: 100 })
      .expect(200);
    expect(res.body.limit).toBe(100);

    await sa.agent.get('/api/audit-logs').query({ limit: 101 }).expect(400);
  });

  it('xem chi tiết một log', async () => {
    const list = await sa.agent.get('/api/audit-logs').expect(200);
    const first = list.body.items[0];

    const detail = await sa.agent
      .get(`/api/audit-logs/${first.id}`)
      .expect(200);
    expect(detail.body.id).toBe(first.id);
  });

  it('export trả đầy đủ items + total', async () => {
    const res = await sa.agent.get('/api/audit-logs/export').expect(200);
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.total).toBeGreaterThan(0);
  });

  it('user không có read all bị chặn', async () => {
    const other = await loginAs(app, 'read_user');
    await other.agent.get('/api/audit-logs').expect(403);
  });
});
