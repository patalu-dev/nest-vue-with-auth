/**
 * Đánh giá quyền dùng chung cho router, sidebar và các page.
 *
 * Sao chép đúng ngữ nghĩa cũ của `useAuth.can`:
 * - Flatten permissions từ tất cả role (fallback `user.permissions`).
 * - Inverted (cannot) thắng nếu match.
 * - Sau đó mới xét các permission thường (can).
 *
 * Ngoại lệ có chủ đích: action `view` (dùng cho menu/route) được coi là
 * tương đương `read` (action backend dùng trong @CheckPolicies), để role
 * chỉ có `read X` vẫn mở được trang X.
 */
export interface PermissionLike {
  action?: unknown
  subject?: unknown
  inverted?: boolean
  conditions?: unknown
}

export interface UserLike {
  id?: number | string
  username?: string
  mustChangePassword?: boolean
  roles?: Array<{ permissions?: PermissionLike[] }>
  permissions?: PermissionLike[]
}

const ACTION_ALIASES: Record<string, string[]> = {
  view: ['view', 'read'],
}

function flattenPermissions(user: UserLike): PermissionLike[] {
  const fromRoles = Array.isArray(user.roles)
    ? user.roles.flatMap((role) =>
        Array.isArray(role?.permissions) ? role.permissions : [],
      )
    : []

  if (fromRoles.length > 0) return fromRoles
  return Array.isArray(user.permissions) ? user.permissions : []
}

function actionMatches(permissionAction: unknown, action: string): boolean {
  if (typeof permissionAction !== 'string') return false

  const parts = permissionAction.split(',').map((item) => item.trim())
  if (parts.includes('manage')) return true

  const wanted = ACTION_ALIASES[action] ?? [action]
  return wanted.some((item) => parts.includes(item))
}

function subjectMatches(permissionSubject: unknown, subject: string): boolean {
  return permissionSubject === 'all' || permissionSubject === subject
}

function conditionsMatch(
  conditions: unknown,
  user: UserLike,
  data?: any,
): boolean {
  if (!conditions) return true
  if (!data) return false

  try {
    const rawCond =
      typeof conditions === 'string' ? conditions : JSON.stringify(conditions)

    let resolvedStr = rawCond.replace(
      /"\$\{user\.id\}"/g,
      JSON.stringify(String(user.id)),
    )
    resolvedStr = resolvedStr.replace(
      /"\$\{user\.username\}"/g,
      JSON.stringify(user.username),
    )
    resolvedStr = resolvedStr.replace(/\$\{user\.id\}/g, String(user.id))
    resolvedStr = resolvedStr.replace(
      /\$\{user\.username\}/g,
      String(user.username),
    )

    const condObj = JSON.parse(resolvedStr)
    for (const key in condObj) {
      if (String(data[key]) !== String(condObj[key])) return false
    }
    return true
  } catch {
    return false
  }
}

/**
 * @param opts.ignoreConditions Dùng cho router để giữ nguyên hành vi cũ
 * (route guard trước đây bỏ qua conditions hoàn toàn).
 */
export function can(
  user: UserLike | null | undefined,
  action: string,
  subject: string,
  data?: any,
  opts?: { ignoreConditions?: boolean },
): boolean {
  if (!user) return false

  try {
    const permissions = flattenPermissions(user)

    const matches = (permission: PermissionLike) =>
      actionMatches(permission.action, action) &&
      subjectMatches(permission.subject, subject) &&
      (opts?.ignoreConditions
        ? true
        : conditionsMatch(permission.conditions, user, data))

    if (permissions.some((permission) => !!permission.inverted && matches(permission))) {
      return false
    }

    return permissions.some(
      (permission) => !permission.inverted && matches(permission),
    )
  } catch {
    return false
  }
}
