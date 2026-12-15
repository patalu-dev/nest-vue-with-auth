import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { TEST_PASSWORD } from './seed-test-data';

export { TEST_PASSWORD };

export function readCookie(
  setCookie: string | string[] | undefined,
  name: string,
): string | undefined {
  const list = Array.isArray(setCookie)
    ? setCookie
    : setCookie
      ? [setCookie]
      : [];
  for (const entry of list) {
    const pair = entry.split(';')[0] ?? '';
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    if (pair.slice(0, eq).trim() === name) {
      return decodeURIComponent(pair.slice(eq + 1));
    }
  }
  return undefined;
}

export type LoggedInAgent = {
  agent: ReturnType<typeof request.agent>;
  csrf: string;
  user: any;
  /** Token thô từ Set-Cookie, dùng cho test rotation/reuse. */
  accessToken?: string;
  refreshToken?: string;
};

/**
 * Đăng nhập và trả về supertest agent đã giữ cookie phiên + CSRF token.
 * Agent tự gửi cookie cho các request sau.
 */
export async function loginAs(
  app: INestApplication,
  username: string,
  password: string = TEST_PASSWORD,
): Promise<LoggedInAgent> {
  const agent = request.agent(app.getHttpServer());
  const res = await agent.post('/api/auth/login').send({ username, password });

  if (res.status !== 200 && res.status !== 201) {
    throw new Error(
      `Đăng nhập "${username}" thất bại: ${res.status} ${JSON.stringify(res.body)}`,
    );
  }

  const csrf = readCookie(res.headers['set-cookie'], 'csrf_token');
  if (!csrf) {
    throw new Error('Không nhận được csrf_token cookie sau khi đăng nhập');
  }

  return {
    agent,
    csrf,
    user: res.body?.user,
    accessToken: readCookie(res.headers['set-cookie'], 'access_token'),
    refreshToken: readCookie(res.headers['set-cookie'], 'refresh_token'),
  };
}

/** Header CSRF cho các request ghi (POST/PATCH/DELETE). */
export function csrfHeader(token: string): Record<string, string> {
  return { 'X-CSRF-Token': token };
}
