import { describe, expect, it } from 'vitest'
import { can, type PermissionLike, type UserLike } from './permissions'

const userWith = (
  permissions: PermissionLike[],
  extra: Partial<UserLike> = {},
): UserLike => ({
  id: 7,
  username: 'alice',
  roles: [{ permissions }],
  ...extra,
})

describe('can', () => {
  it('trả false khi chưa đăng nhập', () => {
    expect(can(null, 'read', 'User')).toBe(false)
    expect(can(undefined, 'read', 'User')).toBe(false)
  })

  it('trả false khi không có permission nào', () => {
    expect(can(userWith([]), 'read', 'User')).toBe(false)
  })

  it('gộp permission từ nhiều role', () => {
    const user: UserLike = {
      id: 1,
      roles: [
        { permissions: [{ action: 'read', subject: 'User' }] },
        { permissions: [{ action: 'delete', subject: 'User' }] },
      ],
    }
    expect(can(user, 'read', 'User')).toBe(true)
    expect(can(user, 'delete', 'User')).toBe(true)
  })

  it('fallback sang user.permissions khi role không có permission', () => {
    const user: UserLike = {
      id: 1,
      roles: [{ permissions: [] }],
      permissions: [{ action: 'read', subject: 'Role' }],
    }
    expect(can(user, 'read', 'Role')).toBe(true)
  })

  it('manage khớp mọi action', () => {
    const user = userWith([{ action: 'manage', subject: 'User' }])
    expect(can(user, 'read', 'User')).toBe(true)
    expect(can(user, 'create', 'User')).toBe(true)
    expect(can(user, 'delete', 'User')).toBe(true)
  })

  it('hỗ trợ action phân tách bằng dấu phẩy', () => {
    const user = userWith([{ action: 'create, update , delete', subject: 'Role' }])
    expect(can(user, 'update', 'Role')).toBe(true)
    expect(can(user, 'delete', 'Role')).toBe(true)
    expect(can(user, 'read', 'Role')).toBe(false)
  })

  it('subject = all khớp mọi subject', () => {
    const user = userWith([{ action: 'read', subject: 'all' }])
    expect(can(user, 'read', 'User')).toBe(true)
    expect(can(user, 'read', 'Permission')).toBe(true)
  })

  it('chỉ khớp đúng subject', () => {
    const user = userWith([{ action: 'read', subject: 'User' }])
    expect(can(user, 'read', 'User')).toBe(true)
    expect(can(user, 'read', 'Role')).toBe(false)
  })

  it('deny (inverted) thắng grant', () => {
    const user = userWith([
      { action: 'manage', subject: 'all' },
      { action: 'update', subject: 'Role', inverted: true },
    ])
    expect(can(user, 'read', 'Role')).toBe(true)
    expect(can(user, 'update', 'Role')).toBe(false)
  })

  it('deny ở role này thắng grant ở role khác', () => {
    const user: UserLike = {
      id: 1,
      roles: [
        { permissions: [{ action: 'manage', subject: 'all' }] },
        {
          permissions: [
            { action: 'create,update,delete', subject: 'Permission', inverted: true },
          ],
        },
      ],
    }
    expect(can(user, 'read', 'Permission')).toBe(true)
    expect(can(user, 'create', 'Permission')).toBe(false)
  })

  it('action view tương đương read (alias)', () => {
    const user = userWith([{ action: 'read', subject: 'User' }])
    expect(can(user, 'view', 'User')).toBe(true)
  })

  it('alias một chiều: permission view không cấp read', () => {
    const user = userWith([{ action: 'view', subject: 'User' }])
    expect(can(user, 'view', 'User')).toBe(true)
    expect(can(user, 'read', 'User')).toBe(false)
  })

  it('đánh giá conditions với ${user.id} và ${user.username}', () => {
    const user = userWith([
      {
        action: 'update',
        subject: 'User',
        conditions: { id: '${user.id}', username: '${user.username}' },
      },
    ])

    expect(can(user, 'update', 'User', { id: 7, username: 'alice' })).toBe(true)
    expect(can(user, 'update', 'User', { id: 8, username: 'alice' })).toBe(false)
  })

  it('conditions dạng string JSON cũng được resolve', () => {
    const user = userWith([
      {
        action: 'read',
        subject: 'User',
        conditions: '{"id":"${user.id}"}',
      },
    ])
    expect(can(user, 'read', 'User', { id: 7 })).toBe(true)
    expect(can(user, 'read', 'User', { id: 9 })).toBe(false)
  })

  it('conditions không có data để so sánh -> false', () => {
    const user = userWith([
      { action: 'read', subject: 'User', conditions: { id: 7 } },
    ])
    expect(can(user, 'read', 'User')).toBe(false)
  })

  it('conditions sai cú pháp JSON -> false (không throw)', () => {
    const user = userWith([
      { action: 'read', subject: 'User', conditions: '{not-json' },
    ])
    expect(can(user, 'read', 'User', { id: 7 })).toBe(false)
  })

  it('ignoreConditions bỏ qua kiểm tra conditions', () => {
    const user = userWith([
      { action: 'view', subject: 'User', conditions: { id: 999 } },
    ])
    expect(can(user, 'view', 'User', { id: 7 })).toBe(false)
    expect(
      can(user, 'view', 'User', { id: 7 }, { ignoreConditions: true }),
    ).toBe(true)
  })

  it('deny có conditions không khớp thì không chặn grant', () => {
    const user = userWith([
      { action: 'read', subject: 'User' },
      {
        action: 'read',
        subject: 'User',
        inverted: true,
        conditions: { id: 999 },
      },
    ])
    expect(can(user, 'read', 'User', { id: 7 })).toBe(true)
    expect(can(user, 'read', 'User', { id: 999 })).toBe(false)
  })

  it('bỏ qua permission có action không phải string', () => {
    const user = userWith([
      { action: undefined, subject: 'User' },
      { action: 123, subject: 'User' },
    ])
    expect(can(user, 'read', 'User')).toBe(false)
  })
})
