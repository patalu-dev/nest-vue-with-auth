<script setup lang="ts">
import { ref, onMounted, watch, computed } from 'vue'
import { useBreadcrumb } from '@/composables/useBreadcrumb'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Spinner } from '@/components/ui/spinner'
import { DatePicker } from '@/components/ui/date-picker'
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select'
import {
    ChevronLeft,
    ChevronRight,
    FileSpreadsheet,
    Inbox,
    Search,
    ScrollText,
    X,
} from 'lucide-vue-next'
import { request } from '@/lib/api'
import { useRouter, useRoute } from 'vue-router'
import Detail from './components/Detail.vue'
import { exportAuditLogs } from './lib/exportCsv'
import { AUDIT_DETAIL_SEARCH_KEYS } from './lib/detailKeys'

const { setBreadcrumbs } = useBreadcrumb()
const router = useRouter()
const route = useRoute()

setBreadcrumbs([
    { title: 'Administrator', href: '#' },
    { title: 'Audit Logs' },
])

const actions = [
    'view', 'create', 'read', 'update', 'delete',
    'login', 'logout', 'change-password', 'reset-password',
    'refresh-reuse', 'hard-delete', 'restore',
]
const subjects = ['Auth', 'User', 'Role', 'Permission']

const logs = ref<any[]>([])
const loading = ref(false)
const error = ref<string | null>(null)

const filters = ref({
    detailSearch: '',
    action: '',
    subject: '',
    success: '',
    from: '',
    to: '',
})

const detailKeys = computed(() =>
    filters.value.subject ? (AUDIT_DETAIL_SEARCH_KEYS[filters.value.subject] || []) : []
)

const detailKeysHint = computed(() => detailKeys.value.join(', '))

const detailPlaceholder = computed(() =>
    filters.value.subject
        ? `Tìm trong: ${detailKeysHint.value}`
        : 'Chọn đối tượng trước'
)

watch(() => filters.value.subject, (subject) => {
    if (!subject) filters.value.detailSearch = ''
})

const pagination = ref({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 0,
})

const displayedPages = computed(() => {
    const total = pagination.value.totalPages
    const current = pagination.value.page
    const pages: (number | string)[] = []

    if (total <= 6) {
        for (let i = 1; i <= total; i++) pages.push(i)
        return pages
    }

    if (current <= 3) {
        pages.push(1, 2, 3, 4, '...', total)
    } else if (current >= total - 2) {
        pages.push(1, '...', total - 3, total - 2, total - 1, total)
    } else {
        pages.push(1, '...', current - 1, current, current + 1, '...', total)
    }
    return pages
})

const formatDateTime = (value?: string | null) => {
    if (!value) return '-'
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return value
    return date.toLocaleString('vi-VN')
}

const buildQueryParams = (includePaging = true) => {
    const queryParams = new URLSearchParams()
    if (filters.value.subject && filters.value.detailSearch) queryParams.append('detailSearch', filters.value.detailSearch)
    if (filters.value.action) queryParams.append('action', filters.value.action)
    if (filters.value.subject) queryParams.append('subject', filters.value.subject)
    if (filters.value.success) queryParams.append('success', filters.value.success)
    if (filters.value.from) queryParams.append('from', new Date(`${filters.value.from}T00:00:00`).toISOString())
    if (filters.value.to) queryParams.append('to', new Date(`${filters.value.to}T23:59:59.999`).toISOString())
    if (includePaging) {
        queryParams.append('page', pagination.value.page.toString())
        queryParams.append('limit', pagination.value.limit.toString())
    }
    return queryParams
}

const fetchLogs = async () => {
    loading.value = true
    error.value = null
    try {
        const response = await request(`/audit-logs?${buildQueryParams().toString()}`)
        if (!response.ok) throw new Error('Không thể tải nhật ký hoạt động')

        const result = await response.json()
        logs.value = result.items || []
        pagination.value.total = result.total || 0
        pagination.value.totalPages = result.totalPages || 0
    } catch (err: any) {
        error.value = err.message
        console.error(err)
    } finally {
        loading.value = false
    }
}

const syncFiltersFromUrl = () => {
    filters.value.action = (route.query.action as string) || ''
    filters.value.subject = (route.query.subject as string) || ''
    filters.value.success = (route.query.success as string) || ''
    filters.value.detailSearch = filters.value.subject ? ((route.query.detailSearch as string) || '') : ''
    filters.value.from = ((route.query.from as string) || '').slice(0, 10)
    filters.value.to = ((route.query.to as string) || '').slice(0, 10)
    pagination.value.page = route.query.page ? parseInt(route.query.page as string) : 1
}

const applyFilters = () => {
    pagination.value.page = 1
    router.replace({
        query: {
            detailSearch: (filters.value.subject && filters.value.detailSearch) ? filters.value.detailSearch : undefined,
            action: filters.value.action || undefined,
            subject: filters.value.subject || undefined,
            success: filters.value.success || undefined,
            from: filters.value.from || undefined,
            to: filters.value.to || undefined,
            page: '1',
        },
    })
}

const clearFilters = () => {
    filters.value = { detailSearch: '', action: '', subject: '', success: '', from: '', to: '' }
    applyFilters()
}

const handlePageChange = (newPage: number) => {
    router.replace({
        query: {
            ...route.query,
            page: newPage.toString(),
        },
    })
}

const handleExport = async () => {
    await exportAuditLogs(filters.value)
}

watch(() => route.query, () => {
    syncFiltersFromUrl()
    fetchLogs()
}, { deep: true })

onMounted(() => {
    syncFiltersFromUrl()
    fetchLogs()
})
</script>

<template>
    <div class="flex flex-1 flex-col gap-4 p-4 pt-3">
        <div class="flex flex-col gap-3 md:flex-row md:items-center md:justify-between bg-white px-4 py-3 rounded-lg border border-slate-200/80 shadow-xs">
            <div>
                <div class="flex items-center gap-2">
                    <div class="w-7 h-7 rounded-md bg-blue-600 text-white flex items-center justify-center shadow-xs">
                        <ScrollText class="w-4 h-4" />
                    </div>
                    <h1 class="text-xl font-bold text-slate-900">Nhật ký hoạt động</h1>
                </div>
                <p class="text-xs text-slate-500 mt-1">Theo dõi các thao tác đã thực hiện trên hệ thống</p>
            </div>
        </div>

        <div class="bg-white px-4 py-3 rounded-lg border border-slate-200/80 shadow-xs">
            <div class="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
                <div class="flex flex-col gap-2">
                    <Label for="subject">Đối tượng</Label>
                    <Select v-model="filters.subject">
                        <SelectTrigger id="subject" class="w-full">
                            <SelectValue placeholder="Tất cả" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem v-for="s in subjects" :key="s" :value="s">{{ s }}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div class="flex flex-col gap-2">
                    <Label for="detailSearch">Tìm trong chi tiết</Label>
                    <Input id="detailSearch" v-model="filters.detailSearch"
                        :disabled="!filters.subject"
                        :placeholder="detailPlaceholder"
                        :title="detailKeysHint ? `Key: ${detailKeysHint}` : undefined"
                        @keyup.enter="applyFilters" />
                    <p v-if="detailKeysHint" class="text-[11px] text-gray-400 leading-tight">
                        Key: {{ detailKeysHint }}
                    </p>
                </div>
                <div class="flex flex-col gap-2">
                    <Label for="action">Hành động</Label>
                    <Select v-model="filters.action">
                        <SelectTrigger id="action" class="w-full">
                            <SelectValue placeholder="Tất cả" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem v-for="a in actions" :key="a" :value="a">{{ a }}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div class="flex flex-col gap-2">
                    <Label for="success">Kết quả</Label>
                    <Select v-model="filters.success">
                        <SelectTrigger id="success" class="w-full">
                            <SelectValue placeholder="Tất cả" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="true">Thành công</SelectItem>
                            <SelectItem value="false">Thất bại</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                <div class="flex flex-col gap-2">
                    <Label for="from">Từ ngày</Label>
                    <DatePicker id="from" v-model="filters.from" />
                </div>
                <div class="flex flex-col gap-2">
                    <Label for="to">Đến ngày</Label>
                    <DatePicker id="to" v-model="filters.to" />
                </div>
                <div class="flex items-end gap-2 md:col-span-1 xl:col-span-2">
                    <Button variant="outline" @click="applyFilters" :disabled="loading">
                        <Search class="h-4 w-4" /> Tìm kiếm
                    </Button>
                    <Button variant="secondary" size="icon" @click="clearFilters" :disabled="loading"
                        title="Làm mới bộ lọc">
                        <X class="h-4 w-4" aria-label="Làm mới bộ lọc" />
                    </Button>
                </div>
            </div>
        </div>

        <div v-if="error" class="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-3">
            {{ error }}
        </div>

        <div class="overflow-x-auto border border-gray-200 rounded-lg shadow-sm bg-white">
            <div class="w-full overflow-x-auto">
                <table class="min-w-full divide-y divide-gray-200 text-sm text-left">
                    <thead class="text-gray-700 font-medium h-8">
                        <tr>
                            <th class="px-4 py-1 border-b whitespace-nowrap w-12 text-center">STT</th>
                            <th class="px-4 py-1 border-b whitespace-nowrap">Thời gian</th>
                            <th class="px-4 py-1 border-b whitespace-nowrap">Người thực hiện</th>
                            <th class="px-4 py-1 border-b whitespace-nowrap">Hành động</th>
                            <th class="px-4 py-1 border-b whitespace-nowrap">Đối tượng</th>
                            <th class="px-4 py-1 border-b whitespace-nowrap">Target</th>
                            <th class="px-4 py-1 border-b whitespace-nowrap text-center">Kết quả</th>
                            <th class="px-4 py-1 border-b whitespace-nowrap">IP</th>
                            <th class="px-4 py-1 border-b whitespace-nowrap text-center">Chi tiết</th>
                        </tr>
                    </thead>
                    <tbody class="divide-y divide-gray-200">
                        <tr v-if="loading">
                            <td colspan="9" class="px-4 py-12 text-center">
                                <div class="flex flex-col items-center justify-center gap-3">
                                    <Spinner class="w-6 h-6 text-gray-400" />
                                    <span class="text-sm text-gray-400">Đang tải dữ liệu...</span>
                                </div>
                            </td>
                        </tr>
                        <tr v-else-if="logs.length === 0">
                            <td colspan="9" class="px-4 py-16 text-center text-gray-500">
                                <div class="flex flex-col items-center justify-center">
                                    <Inbox class="w-12 h-12 text-gray-200 mb-4" />
                                    <p class="text-base text-gray-400">Không có dữ liệu để hiển thị</p>
                                </div>
                            </td>
                        </tr>
                        <tr v-else class="hover:bg-gray-50/80 transition-colors h-10"
                            v-for="(log, index) in logs" :key="log.id">
                            <td class="px-4 py-1 whitespace-nowrap text-center">
                                {{ (pagination.page - 1) * pagination.limit + index + 1 }}
                            </td>
                            <td class="px-4 py-1 whitespace-nowrap">{{ formatDateTime(log.createdAt) }}</td>
                            <td class="px-4 py-1 whitespace-nowrap">
                                {{ log.actorUsername || '-' }}
                            </td>
                            <td class="px-4 py-1 whitespace-nowrap">
                                <code class="bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded text-xs">{{ log.action }}</code>
                            </td>
                            <td class="px-4 py-1 whitespace-nowrap">
                                <code class="bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-xs">{{ log.subject }}</code>
                            </td>
                            <td class="px-4 py-1 whitespace-nowrap">{{ log.targetId || '-' }}</td>
                            <td class="px-4 py-1 whitespace-nowrap text-center">
                                <Badge :variant="log.success ? 'outline' : 'destructive'" class="font-semibold shadow-none">
                                    {{ log.success ? 'Thành công' : 'Thất bại' }}
                                </Badge>
                            </td>
                            <td class="px-4 py-1 whitespace-nowrap">{{ log.ip || '-' }}</td>
                            <td class="px-4 py-1 whitespace-nowrap text-center">
                                <Detail :log="log" />
                            </td>
                        </tr>
                    </tbody>
                </table>
            </div>
        </div>

        <div class="flex flex-col md:flex-row items-center justify-between px-2">
            <div class="text-sm text-gray-500 md:text-center md:mb-0 mb-4">
                Hiển thị từ {{ (pagination.page - 1) * pagination.limit + 1 }}-{{ Math.min(pagination.page *
                    pagination.limit, pagination.total) }} / {{ pagination.total }} kết quả
            </div>
            <div class="flex items-center gap-2">
                <Button variant="outline" size="icon-sm" :disabled="loading" @click="handleExport"
                    title="Xuất CSV">
                    <FileSpreadsheet class="h-4 w-4 text-green-600" />
                </Button>
                <Button variant="outline" size="sm" :disabled="pagination.page <= 1 || loading"
                    @click="handlePageChange(pagination.page - 1)">
                    <ChevronLeft class="h-4 w-4 mr-1" /> Trước
                </Button>
                <div class="flex items-center gap-1">
                    <template v-for="(p, i) in displayedPages" :key="i">
                        <Button v-if="typeof p === 'number'" size="icon-sm"
                            :variant="p === pagination.page ? 'outline' : 'ghost'" @click="handlePageChange(p)"
                            :disabled="loading">
                            {{ p }}
                        </Button>
                        <span v-else class="px-2 text-gray-400">...</span>
                    </template>
                </div>
                <Button variant="outline" size="sm" :disabled="pagination.page >= pagination.totalPages || loading"
                    @click="handlePageChange(pagination.page + 1)">
                    Sau
                    <ChevronRight class="h-4 w-4 ml-1" />
                </Button>
            </div>
        </div>
    </div>
</template>

<style scoped></style>
