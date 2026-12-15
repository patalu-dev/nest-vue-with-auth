import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp } from './utils/create-test-app';
import { resetDatabase } from './utils/reset-db';
import { seedTestData } from './utils/seed-test-data';
import { csrfHeader, loginAs } from './utils/auth-agent';

/**
 * Ma trận RBAC + deny-overrides + chống IDOR đọc tài khoản super_admin.
 * 4 lần login (user, read_user, admin, sa).
 */
describe('RBAC (e2e)', () => {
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

  it('chặn request chưa xác thực', async () => {
    await request(app.getHttpServer()).get('/api/users').expect(401);
  });

  it('user thường không có read User -> 403', async () => {
    const { agent } = await loginAs(app, 'user');
    await agent.get('/api/users').expect(403);
  });

  it('read_user đọc được list nhưng không thấy / không đọc được super_admin', async () => {
    const { agent } = await loginAs(app, 'read_user');

    const list = await agent.get('/api/users').expect(200);
    const usernames = (list.body.items as Array<{ username: string }>).map(
      (u) => u.username,
    );
    expect(usernames).not.toContain('sa');

    const idor = await agent.get(`/api/users/${seed.users.sa.id}`).expect(403);
    expect(String(idor.body.message)).toContain('super_admin');
  });

  it('admin: manage all nhưng bị deny Role/Permission chặn ghi', async () => {
    const { agent, csrf } = await loginAs(app, 'admin');

    // 'read' không nằm trong deny list -> vẫn xem được, nhưng bị ẩn super_admin
    const roles = await agent.get('/api/roles').expect(200);
    const names = (roles.body.items as Array<{ name: string }>).map(
      (r) => r.name,
    );
    expect(names).not.toContain('super_admin');

    const patchRole = await agent
      .patch(`/api/roles/${seed.roles.admin.id}`)
      .set(csrfHeader(csrf))
      .send({ description: 'denied' })
      .expect(403);
    expect(String(patchRole.body.message)).toContain('không có quyền');

    await agent
      .post('/api/roles')
      .set(csrfHeader(csrf))
      .send({ name: 'admin-made-role' })
      .expect(403);

    await agent
      .delete(`/api/permissions/${seed.permissions['read User'].id}`)
      .set(csrfHeader(csrf))
      .expect(403);

    // IDOR: không đọc được tài khoản super_admin
    const idor = await agent.get(`/api/users/${seed.users.sa.id}`).expect(403);
    expect(String(idor.body.message)).toContain('super_admin');

    // Không xóa được super_admin
    await agent
      .delete(`/api/users/${seed.users.sa.id}`)
      .set(csrfHeader(csrf))
      .expect(403);
  });

  it('super_admin vượt deny và thấy toàn bộ dữ liệu', async () => {
    const { agent, csrf } = await loginAs(app, 'sa');

    const list = await agent.get('/api/users').expect(200);
    const usernames = (list.body.items as Array<{ username: string }>).map(
      (u) => u.username,
    );
    expect(usernames).toContain('sa');
    expect(usernames).toContain('admin');

    await agent
      .patch(`/api/roles/${seed.roles.admin.id}`)
      .set(csrfHeader(csrf))
      .send({ description: 'updated by super admin' })
      .expect(200);

    const saUser = await agent
      .get(`/api/users/${seed.users.sa.id}`)
      .expect(200);
    expect(saUser.body.username).toBe('sa');
  });
});
