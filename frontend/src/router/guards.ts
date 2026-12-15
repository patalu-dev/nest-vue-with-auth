import type { RouteLocationNormalized, RouteLocationRaw } from 'vue-router'
import { can as checkPermission, type UserLike } from '@/lib/permissions'

/**
 * Factory tạo navigation guard cho router.
 *
 * Tách khỏi `router/index.ts` để test được logic thuần mà không cần DOM hay
 * mount toàn bộ app. `router/index.ts` truyền getter đọc `user.value`.
 */
export function createAuthGuard(
  getUser: () => UserLike | null | undefined,
): (to: RouteLocationNormalized) => true | RouteLocationRaw {
  return (to) => {
    const currentUser = getUser()

    if (to.meta.requiresAuth && !currentUser) {
      return { name: 'login', query: { redirect: to.fullPath } }
    }

    // Bắt buộc đổi mật khẩu lần đầu / sau khi admin reset:
    // giữ ở màn login, dialog đổi mật khẩu sẽ tự bật.
    if (currentUser?.mustChangePassword && to.name !== 'login') {
      return { name: 'login' }
    }

    if (to.name === 'login' && currentUser && !currentUser.mustChangePassword) {
      return { name: 'dashboard' }
    }

    // Enforce phân quyền FE (BE vẫn là chốt chặn): route có meta.action/subject
    // mà không đủ quyền -> dashboard. Giữ ignoreConditions như hành vi cũ.
    const action = to.meta.action as string | undefined
    const subject = to.meta.subject as string | undefined
    if (
      action &&
      subject &&
      currentUser &&
      !checkPermission(currentUser, action, subject, undefined, {
        ignoreConditions: true,
      })
    ) {
      return { name: 'dashboard' }
    }

    return true
  }
}
