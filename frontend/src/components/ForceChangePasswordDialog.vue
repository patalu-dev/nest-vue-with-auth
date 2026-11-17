<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-vue-next'
import { toast } from 'vue-sonner'
import { request } from '@/lib/api'
import { useAuth } from '@/composables/useAuth'

const props = defineProps<{
  open: boolean
  initialPassword?: string
}>()

const emit = defineEmits(['success'])

const router = useRouter()
const { setAuth, logout } = useAuth()

const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const showCurrentPassword = ref(false)
const showNewPassword = ref(false)
const showConfirmPassword = ref(false)
const loading = ref(false)
const error = ref('')

watch(
  () => [props.open, props.initialPassword] as const,
  ([open, initial]) => {
    if (open) {
      currentPassword.value = initial || ''
      newPassword.value = ''
      confirmPassword.value = ''
      showCurrentPassword.value = false
      showNewPassword.value = false
      showConfirmPassword.value = false
      error.value = ''
    }
  },
  { immediate: true },
)

const validate = (): boolean => {
  if (!currentPassword.value) {
    error.value = 'Vui lòng nhập mật khẩu hiện tại'
    return false
  }
  if (!/^(?=.*[A-Za-z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,72}$/.test(newPassword.value)) {
    error.value = 'Mật khẩu mới tối thiểu 8 ký tự, gồm chữ, số và ký tự đặc biệt'
    return false
  }
  if (newPassword.value !== confirmPassword.value) {
    error.value = 'Mật khẩu nhập lại không khớp'
    return false
  }
  return true
}

const submit = async () => {
  error.value = ''
  if (!validate()) return

  loading.value = true
  try {
    const response = await request('/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        currentPassword: currentPassword.value,
        newPassword: newPassword.value,
      }),
    })

    const data = await response.json().catch(() => null)
    if (!response.ok) {
      const message = Array.isArray(data?.message) ? data.message.join(', ') : data?.message
      throw new Error(message || 'Có lỗi xảy ra khi đổi mật khẩu')
    }
    if (!data?.user) {
      throw new Error('Không nhận được thông tin người dùng sau khi đổi mật khẩu')
    }

    // Backend đã rotate token cho session hiện tại (session cũ bị thu hồi)
    setAuth(data.user)
    currentPassword.value = ''
    newPassword.value = ''
    confirmPassword.value = ''
    emit('success')

    toast('Thành công', {
      description: 'Đổi mật khẩu thành công, đang vào hệ thống...',
      position: 'top-center',
    })
    router.push('/dashboard')
  } catch (err: any) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

const handleLogout = async () => {
  loading.value = true
  try {
    await logout()
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="() => {}">
    <DialogContent
      class="sm:max-w-[440px]"
      :show-close-button="false"
      @escape-keydown.prevent
      @pointer-down-outside.prevent
      @interact-outside.prevent
    >
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2">
          <KeyRound class="h-5 w-5" />
          Đổi mật khẩu lần đầu
        </DialogTitle>
        <DialogDescription>
          Tài khoản của bạn đang dùng mật khẩu mặc định hoặc vừa được quản trị viên đặt lại.
          Vui lòng đổi mật khẩu mới trước khi tiếp tục sử dụng hệ thống.
        </DialogDescription>
      </DialogHeader>

      <form class="grid gap-4" @submit.prevent="submit">
        <div class="grid gap-2">
          <Label for="force-current-password">Mật khẩu hiện tại</Label>
          <div class="relative">
            <Input
              id="force-current-password"
              v-model="currentPassword"
              :type="showCurrentPassword ? 'text' : 'password'"
              placeholder="Nhập mật khẩu hiện tại"
              :disabled="loading"
            />
            <button
              type="button"
              class="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              @click="showCurrentPassword = !showCurrentPassword"
            >
              <Eye v-if="!showCurrentPassword" class="h-4 w-4" />
              <EyeOff v-else class="h-4 w-4" />
            </button>
          </div>
        </div>

        <div class="grid gap-2">
          <Label for="force-new-password">Mật khẩu mới</Label>
          <div class="relative">
            <Input
              id="force-new-password"
              v-model="newPassword"
              :type="showNewPassword ? 'text' : 'password'"
              placeholder="Tối thiểu 8 ký tự, gồm chữ, số, ký tự đặc biệt"
              :disabled="loading"
            />
            <button
              type="button"
              class="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              @click="showNewPassword = !showNewPassword"
            >
              <Eye v-if="!showNewPassword" class="h-4 w-4" />
              <EyeOff v-else class="h-4 w-4" />
            </button>
          </div>
        </div>

        <div class="grid gap-2">
          <Label for="force-confirm-password">Xác nhận mật khẩu mới</Label>
          <div class="relative">
            <Input
              id="force-confirm-password"
              v-model="confirmPassword"
              :type="showConfirmPassword ? 'text' : 'password'"
              placeholder="Nhập lại mật khẩu mới"
              :disabled="loading"
            />
            <button
              type="button"
              class="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              @click="showConfirmPassword = !showConfirmPassword"
            >
              <Eye v-if="!showConfirmPassword" class="h-4 w-4" />
              <EyeOff v-else class="h-4 w-4" />
            </button>
          </div>
        </div>

        <p v-if="error" class="text-sm text-red-500">{{ error }}</p>

        <DialogFooter class="gap-2 sm:justify-between">
          <Button type="button" variant="outline" :disabled="loading" @click="handleLogout">
            Đăng xuất
          </Button>
          <Button type="submit" :disabled="loading">
            <Loader2 v-if="loading" class="mr-2 h-4 w-4 animate-spin" />
            {{ loading ? 'Đang xử lý...' : 'Đổi mật khẩu' }}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
