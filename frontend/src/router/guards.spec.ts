import { describe, expect, it } from 'vitest'
import type { RouteLocationNormalized } from 'vue-router'
import type { PermissionLike, UserLike } from '@/lib/permissions'
import { createAuthGuard } from './guards'

const route = (overrides: {
  name?: string
  fullPath?: string
  meta?: Record<string, unknown>
} = {}) =>
  ({
    name: 'users.index',
    fullPath: '/users',
    meta: { requiresAuth: true, action: 'view', subject: 'User' },
    ...overrides,
  }) as unknown as RouteLocationNormalized

const makeUser = (
  permissions: PermissionLike[] = [],
  extra: Partial<UserLike> = {},
): UserLike => ({
  id: 1,
  username: 'alice',
  roles: [{ permissions }],
  ...extra,
})

describe('createAuthGuard', () => {
  it('chặn route cần đăng nhập khi chưa có user và lưu redirect', () => {
    const guard = createAuthGuard(() => null)
    expect(guard(route({ fullPath: '/users?page=2' }))).toEqual({
      name: 'login',
      query: { redirect: '/users?page=2' },
    })
  })

  it('cho qua route công khai khi chưa đăng nhập', () => {
    const guard = createAuthGuard(() => null)
    expect(
      guard(route({ name: 'login', meta: { requiresAuth: false } })),
    ).toBe(true)
  })

  it('buộc user chưa đổi mật khẩu quay lại login', () => {
    const user = makeUser([{ action: 'manage', subject: 'all' }], {
      mustChangePassword: true,
    })
    const guard = createAuthGuard(() => user)
    expect(guard(route())).toEqual({ name: 'login' })
  })

  it('cho phép chính route login khi đang buộc đổi mật khẩu', () => {
    const user = makeUser([], { mustChangePassword: true })
    const guard = createAuthGuard(() => user)
    expect(
      guard(route({ name: 'login', meta: { requiresAuth: false } })),
    ).toBe(true)
  })

  it('user đã đăng nhập vào route login thì chuyển về dashboard', () => {
    const guard = createAuthGuard(() => makeUser())
    expect(
      guard(route({ name: 'login', meta: { requiresAuth: false } })),
    ).toEqual({ name: 'dashboard' })
  })

  it('chặn route khi thiếu quyền theo meta.action/subject', () => {
    const guard = createAuthGuard(() => makeUser([]))
    expect(guard(route())).toEqual({ name: 'dashboard' })
  })

  it('cho qua route khi có quyền (read cấp cho view)', () => {
    const guard = createAuthGuard(() =>
      makeUser([{ action: 'read', subject: 'User' }]),
    )
    expect(guard(route())).toBe(true)
  })

  it('deny-overrides cũng chặn ở router guard', () => {
    const guard = createAuthGuard(() =>
      makeUser([
        { action: 'manage', subject: 'all' },
        { action: 'view', subject: 'User', inverted: true },
      ]),
    )
    expect(guard(route())).toEqual({ name: 'dashboard' })
  })

  it('route không có action/subject thì không kiểm tra permission', () => {
    const guard = createAuthGuard(() => makeUser([]))
    expect(
      guard(
        route({
          name: 'dashboard',
          meta: { requiresAuth: true, title: 'Dashboard' },
        }),
      ),
    ).toBe(true)
  })

  it('bỏ qua conditions ở router guard (giữ hành vi cũ)', () => {
    const guard = createAuthGuard(() =>
      makeUser([
        { action: 'view', subject: 'User', conditions: { id: 999 } },
      ]),
    )
    expect(guard(route())).toBe(true)
  })

  it('route công khai có action/subject nhưng chưa đăng nhập vẫn cho qua', () => {
    const guard = createAuthGuard(() => null)
    expect(
      guard(
        route({
          name: 'login',
          meta: { requiresAuth: false, action: 'view', subject: 'User' },
        }),
      ),
    ).toBe(true)
  })
})
