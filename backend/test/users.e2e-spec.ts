import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { User } from '../src/users/entities/user.entity';
import { createTestApp } from './utils/create-test-app';
import { resetDatabase } from './utils/reset-db';
import { seedTestData } from './utils/seed-test-data';
import { csrfHeader, loginAs } from './utils/auth-agent';

/**
 * Vòng đời quản trị người dùng: tạo/sửa/xóa mềm/khôi phục, chặn đổi password
 * qua PATCH, chặn tự khóa/tự đổi quyền/tự xóa, bảo vệ super_admin, export CSV.
 * 2 lần login (sa, admin).
 */
describe('Users management (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let seed: Awaited<ReturnType<typeof seedTestData>>;
  let sa: Awaited<ReturnType<typeof loginAs>>;
  let admin: Awaited<ReturnType<typeof loginAs>>;
  let createdId: number;

  const basePayload = () => ({
    name: 'QA User',
    username: 'qa_user',
    password: 'InitPass1!',
    isActive: true,
    roleIds: [seed.roles.user.id],
  });

  beforeAll(async () => {
    app = await createTestApp();
    dataSource = app.get(DataSource);
    await resetDatabase(dataSource);
    seed = await seedTestData(dataSource);
    sa = await loginAs(app, 'sa');
    admin = await loginAs(app, 'admin');
  });

  afterAll(async () => {
    await app?.close();
  });

  it('super_admin tạo user -> hash password, ép đổi pass, không lộ hash', async () => {
    const res = await sa.agent
      .post('/api/users')
      .set(csrfHeader(sa.csrf))
      .send(basePayload())
      .expect(201);

    createdId = res.body.id;
    expect(res.body.username).toBe('qa_user');
    expect(res.body.mustChangePassword).toBe(true);
    expect(res.body).not.toHaveProperty('password');
    expect(res.body).not.toHaveProperty('refreshToken');

    const stored = await dataSource
      .getRepository(User)
      .findOneBy({ id: createdId });
    expect(stored?.password).not.toBe('InitPass1!');
    expect(stored?.password).toMatch(/^\$2[aby]\$/);
  });

  it('từ chối username trùng đang active', async () => {
    const res = await sa.agent
      .post('/api/users')
      .set(csrfHeader(sa.csrf))
      .send({ ...basePayload(), name: 'Duplicate' })
      .expect(409);
    expect(String(res.body.message)).toContain('Username');
  });

  it('từ chối tạo user thiếu trường bắt buộc hoặc field lạ', async () => {
    const { isActive, ...missingActive } = basePayload();
    expect(isActive).toBe(true);

    await sa.agent
      .post('/api/users')
      .set(csrfHeader(sa.csrf))
      .send({ ...(missingActive as any), username: 'qa_missing' })
      .expect(400);

    await sa.agent
      .post('/api/users')
      .set(csrfHeader(sa.csrf))
      .send({ ...basePayload(), username: 'qa_extra', isSuper: true })
      .expect(400);
  });

  it('sanitize HTML trong tên khi tạo', async () => {
    const res = await sa.agent
      .post('/api/users')
      .set(csrfHeader(sa.csrf))
      .send({
        ...basePayload(),
        name: '<b>Bold</b>Name',
        username: 'qa_xss',
      })
      .expect(201);
    expect(res.body.name).toBe('BoldName');
  });

  it('lọc theo username trả đúng bản ghi', async () => {
    const res = await sa.agent
      .get('/api/users')
      .query({ username: 'qa_user' })
      .expect(200);
    expect(res.body.total).toBe(1);
    expect(res.body.items[0].id).toBe(createdId);
  });

  it('PATCH cập nhật tên nhưng chặn đổi password qua DTO', async () => {
    const res = await sa.agent
      .patch(`/api/users/${createdId}`)
      .set(csrfHeader(sa.csrf))
      .send({ name: 'QA Updated' })
      .expect(200);
    expect(res.body.name).toBe('QA Updated');

    const blocked = await sa.agent
      .patch(`/api/users/${createdId}`)
      .set(csrfHeader(sa.csrf))
      .send({ password: 'Hacked1!' })
      .expect(400);
    expect(JSON.stringify(blocked.body.message)).toContain('password');
  });

  it('admin không tự khóa, tự đổi vai trò hay tự xóa chính mình', async () => {
    const selfLock = await admin.agent
      .patch(`/api/users/${seed.users.admin.id}`)
      .set(csrfHeader(admin.csrf))
      .send({ isActive: false })
      .expect(403);
    expect(String(selfLock.body.message)).toContain('chính mình');

    const selfRole = await admin.agent
      .patch(`/api/users/${seed.users.admin.id}`)
      .set(csrfHeader(admin.csrf))
      .send({ roleIds: [seed.roles.reader.id] })
      .expect(403);
    expect(String(selfRole.body.message)).toContain('vai trò');

    await admin.agent
      .delete(`/api/users/${seed.users.admin.id}`)
      .set(csrfHeader(admin.csrf))
      .expect(403);
  });

  it('admin không thao tác được lên tài khoản super_admin', async () => {
    const res = await admin.agent
      .delete(`/api/users/${seed.users.sa.id}`)
      .set(csrfHeader(admin.csrf))
      .expect(403);
    expect(String(res.body.message)).toContain('super_admin');
  });

  it('admin reset mật khẩu user về mặc định + bắt đổi pass', async () => {
    const res = await admin.agent
      .post(`/api/users/${createdId}/reset-password`)
      .set(csrfHeader(admin.csrf))
      .expect(201);
    expect(String(res.body.message)).toContain('123456');

    const stored = await dataSource
      .getRepository(User)
      .findOneBy({ id: createdId });
    expect(stored?.mustChangePassword).toBe(true);
    expect(stored?.refreshToken).toBeNull();
  });

  it('xóa mềm -> ẩn khỏi list -> hiện khi showDeleted -> khôi phục', async () => {
    await sa.agent
      .delete(`/api/users/${createdId}`)
      .set(csrfHeader(sa.csrf))
      .expect(200);

    await sa.agent.get(`/api/users/${createdId}`).expect(404);

    const hidden = await sa.agent
      .get('/api/users')
      .query({ username: 'qa_user' })
      .expect(200);
    expect(hidden.body.total).toBe(0);

    const deleted = await sa.agent
      .get('/api/users')
      .query({ username: 'qa_user', showDeleted: 'true' })
      .expect(200);
    expect(deleted.body.total).toBe(1);

    // Admin thường không được xem danh sách đã xóa, không được khôi phục hay xóa vĩnh viễn
    await admin.agent
      .get('/api/users')
      .query({ showDeleted: 'true' })
      .expect(403);
    await admin.agent
      .post(`/api/users/${createdId}/restore`)
      .set(csrfHeader(admin.csrf))
      .expect(403);
    await admin.agent
      .delete(`/api/users/${createdId}/permanent`)
      .set(csrfHeader(admin.csrf))
      .expect(403);

    await sa.agent
      .post(`/api/users/${createdId}/restore`)
      .set(csrfHeader(sa.csrf))
      .expect(201);

    await sa.agent.get(`/api/users/${createdId}`).expect(200);
  });

  it('export trả danh sách đầy đủ và không lộ password', async () => {
    const res = await sa.agent.get('/api/users/export').expect(200);
    expect(res.body.total).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(res.body.items)).toBe(true);
    for (const item of res.body.items) {
      expect(item).not.toHaveProperty('password');
      expect(item).not.toHaveProperty('refreshToken');
    }
  });
});
