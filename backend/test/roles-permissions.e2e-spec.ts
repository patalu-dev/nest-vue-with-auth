import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { createTestApp } from './utils/create-test-app';
import { resetDatabase } from './utils/reset-db';
import { seedTestData } from './utils/seed-test-data';
import { csrfHeader, loginAs } from './utils/auth-agent';

/**
 * CRUD vai trò/quyền, validate action/subject/conditions, và các lớp bảo vệ
 * (deny-overrides, super_admin, elevated manage/all).
 * 2 lần login (sa, admin).
 */
describe('Roles & Permissions (e2e)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let seed: Awaited<ReturnType<typeof seedTestData>>;
  let sa: Awaited<ReturnType<typeof loginAs>>;
  let admin: Awaited<ReturnType<typeof loginAs>>;
  let roleId: number;
  let elevatedPermissionId: number;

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

  it('super_admin tạo role kèm permission', async () => {
    const res = await sa.agent
      .post('/api/roles')
      .set(csrfHeader(sa.csrf))
      .send({
        name: 'qa_role',
        description: 'role for e2e',
        permissionIds: [seed.permissions['read User'].id],
      })
      .expect(201);

    roleId = res.body.id;
    expect(res.body.name).toBe('qa_role');
    expect(
      (res.body.permissions as Array<{ name: string }>).map((p) => p.name),
    ).toContain('read User');
  });

  it('từ chối tên role trùng', async () => {
    const res = await sa.agent
      .post('/api/roles')
      .set(csrfHeader(sa.csrf))
      .send({ name: 'qa_role' })
      .expect(409);
    expect(String(res.body.message)).toContain('đã tồn tại');
  });

  it('validate DTO khi tạo role', async () => {
    await sa.agent
      .post('/api/roles')
      .set(csrfHeader(sa.csrf))
      .send({ name: 'x'.repeat(51) })
      .expect(400);
  });

  it('cập nhật rồi xóa role không còn ai dùng', async () => {
    const updated = await sa.agent
      .patch(`/api/roles/${roleId}`)
      .set(csrfHeader(sa.csrf))
      .send({ description: 'updated' })
      .expect(200);
    expect(updated.body.description).toBe('updated');

    await sa.agent
      .delete(`/api/roles/${roleId}`)
      .set(csrfHeader(sa.csrf))
      .expect(200);

    await sa.agent.get(`/api/roles/${roleId}`).expect(404);
  });

  it('super_admin tạo được quyền elevated manage/all', async () => {
    const res = await sa.agent
      .post('/api/permissions')
      .set(csrfHeader(sa.csrf))
      .send({ name: 'qa manage all', action: 'manage', subject: 'all' })
      .expect(201);
    elevatedPermissionId = res.body.id;
    expect(res.body.action).toBe('manage');
    expect(res.body.subject).toBe('all');
  });

  it('từ chối permission action/subject ngoài whitelist', async () => {
    await sa.agent
      .post('/api/permissions')
      .set(csrfHeader(sa.csrf))
      .send({ name: 'bad action', action: 'hack', subject: 'User' })
      .expect(400);

    await sa.agent
      .post('/api/permissions')
      .set(csrfHeader(sa.csrf))
      .send({ name: 'bad subject', action: 'read', subject: 'Secret' })
      .expect(400);
  });

  it('từ chối conditions vì chưa hỗ trợ row-level ACL', async () => {
    const res = await sa.agent
      .post('/api/permissions')
      .set(csrfHeader(sa.csrf))
      .send({
        name: 'conditional',
        action: 'read',
        subject: 'User',
        conditions: { id: 1 },
      })
      .expect(400);
    expect(String(res.body.message)).toContain('Conditions');
  });

  it('xóa permission vừa tạo', async () => {
    await sa.agent
      .delete(`/api/permissions/${elevatedPermissionId}`)
      .set(csrfHeader(sa.csrf))
      .expect(200);
  });

  it('admin bị deny-overrides chặn tạo role/permission', async () => {
    await admin.agent
      .post('/api/roles')
      .set(csrfHeader(admin.csrf))
      .send({ name: 'admin_role' })
      .expect(403);

    await admin.agent
      .post('/api/permissions')
      .set(csrfHeader(admin.csrf))
      .send({ name: 'admin perm', action: 'read', subject: 'User' })
      .expect(403);
  });

  it('admin không xem được chi tiết role super_admin (service-level)', async () => {
    const res = await admin.agent
      .get(`/api/roles/${seed.roles.super_admin.id}`)
      .expect(403);
    expect(String(res.body.message)).toContain('super_admin');
  });
});
