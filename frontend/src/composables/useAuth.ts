import { h, computed } from 'vue'
import router from '@/router' 
import { API_BASE_URL } from '@/lib/api-config'
import { toast } from 'vue-sonner'
import { XCircle } from 'lucide-vue-next'
import { user, lastActivity, isSessionExpired } from './authState'
import { applyCsrfHeader } from '@/lib/csrf'
import { can as checkPermission } from '@/lib/permissions'

const INACTIVITY_ENABLED = import.meta.env.VITE_INACTIVITY_ENABLED !== 'false'
const INACTIVITY_LIMIT = 30 * 60 * 1000 // 30 minutes

// Chia sẻ lock refresh ở cấp module để các request 401 song song dùng chung
// một lần gọi /auth/refresh, tránh kích hoạt phát hiện refresh-token reuse.
let refreshPromise: Promise<boolean> | null = null

export function useAuth() {
  const setAuth = (newUser: any) => {
    user.value = newUser
    isSessionExpired.value = false // Reset expiry state on new login
    localStorage.setItem('user', JSON.stringify(newUser))
    resetInactivityTimer()
  }

  const clearAuth = () => {
    user.value = null
    localStorage.removeItem('user')
    
    router.push({ name: 'login' })
  }

  const refreshAuthToken = async (): Promise<boolean> => {
    if (!user.value) {
      clearAuth()
      return false
    }

    // Nếu đang có một request refresh khác đang chạy thì chờ nó xong
    if (refreshPromise) {
      return refreshPromise
    }

    refreshPromise = (async () => {
      try {
        const headers = new Headers()
        applyCsrfHeader(headers, 'POST')
        const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          headers,
          credentials: 'include', // Important: include cookies (userId lấy từ token trong cookie, không gửi body)
        })

        if (!response.ok) {
          throw new Error('Refresh token invalid')
        }

        // Cookies are automatically updated by the server
        return true
      } catch (err) {
        clearAuth()
        return false
      } finally {
        refreshPromise = null
      }
    })()

    return refreshPromise
  }

  const login = async (username: string, password: string, redirectPath?: string) => {
    try {
      const headers = new Headers({ 'Content-Type': 'application/json' })
      applyCsrfHeader(headers, 'POST')
      const response = await fetch(`${API_BASE_URL}/auth/login`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ username, password }),
        credentials: 'include', // Important: include cookies
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || 'Đăng nhập thất bại')
      }

      setAuth(data.user)

      // User do admin tạo/reset mật khẩu -> ở lại màn login, LoginForm mở dialog
      // buộc đổi mật khẩu (không điều hướng sang trang khác).
      if (data.user?.mustChangePassword) {
        if (router.currentRoute.value.name !== 'login') {
          router.replace({ name: 'login' })
        }
        return true
      }

      // Chỉ cho redirect nội bộ, chống open redirect sang domain lạ
      const isSafeRedirect = (t: string) =>
        t.startsWith('/') && !t.startsWith('//') && !t.startsWith('/\\') && !t.includes(':') && !t.includes('\\')
      let target = redirectPath || (router.currentRoute.value.query.redirect as string) || '/dashboard'
      if (!isSafeRedirect(target)) {
        target = '/dashboard'
      }
      
      // Nếu target vẫn là trang login hoặc trang chủ thì mặc định về dashboard
      if (target === '/' || target === '/login' || target.startsWith('/?')) {
        target = '/dashboard'
      }
      
      router.push(target)
      
      return true
    } catch (err: any) {
      toast('Lỗi', {
        description: err.message,
        icon: h(XCircle, { class: 'text-red-500 w-5 h-5' }),
        position: 'top-center',
      })
      return false
    }
  }

  const logout = async (notifyServer = true) => {
    // Sau đổi mật khẩu token đã bị backend vô hiệu (tăng tokenVersion,
    // xóa refreshToken) nên gọi /auth/logout chắc chắn 401 -> bỏ qua.
    if (user.value && notifyServer) {
      try {
        const headers = new Headers({ 'Content-Type': 'application/json' })
        applyCsrfHeader(headers, 'POST')
        await fetch(`${API_BASE_URL}/auth/logout`, {
          method: 'POST',
          headers,
          credentials: 'include', // Important: include cookies
        })
      } catch (e) {
        if (import.meta.env.DEV) console.error('Logout failed:', e)
      }
    }
    clearAuth()
  }

  const resetInactivityTimer = () => {
    if (!INACTIVITY_ENABLED || isSessionExpired.value) return
    // memory-only: attacker không sửa được qua localStorage như trước
    lastActivity.value = Date.now()
  }

  const checkInactivity = (silent = false) => {
    if (!INACTIVITY_ENABLED || !user.value || Date.now() - lastActivity.value <= INACTIVITY_LIMIT) return
    if (silent) {
      clearAuth()
    } else {
      isSessionExpired.value = true
    }
  }

  const can = (action: string, subject: string, data?: any) =>
    checkPermission(user.value, action, subject, data)

  return {
    user,
    login,
    logout,
    setAuth,
    refreshAuthToken,
    can,
    checkInactivity,
    resetInactivityTimer,
    isSessionExpired,
    isAuthenticated: computed(() => !!user.value),
    inactivityEnabled: INACTIVITY_ENABLED,
  }
}
