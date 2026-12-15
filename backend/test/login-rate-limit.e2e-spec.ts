import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { createTestApp } from './utils/create-test-app';
import { resetDatabase } from './utils/reset-db';
import { seedTestData } from './utils/seed-test-data';

/**
 * Throttle riêng của /auth/login: 5 request/phút/IP.
 * Dùng 6 lần login nên tách suite riêng để không ảnh hưởng test khác.
 */
describe('Login rate limit (e2e)', () => {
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

  it('cho phép 5 lần rồi trả 429 ở lần thứ 6', async () => {
    const server = app.getHttpServer();

    for (let i = 1; i <= 5; i += 1) {
      await request(server)
        .post('/api/auth/login')
        .send({ username: 'ghost_probe', password: 'WrongPass1!' })
        .expect(401);
    }

    await request(server)
      .post('/api/auth/login')
      .send({ username: 'ghost_probe', password: 'WrongPass1!' })
      .expect(429);
  });

  it('các route khác không bị ảnh hưởng bởi throttle login', async () => {
    await request(app.getHttpServer()).get('/api').expect(200);
  });
});
