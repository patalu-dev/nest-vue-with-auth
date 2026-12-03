<script setup lang="ts">
import { computed } from 'vue'
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Eye } from 'lucide-vue-next'

const props = defineProps<{
    log: any
}>()

const formatDateTime = (value?: string | null) => {
    if (!value) return '-'
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) return value
    return date.toLocaleString('vi-VN')
}

const detailsText = computed(() => {
    if (!props.log?.details) return '-'
    try {
        return JSON.stringify(props.log.details, null, 2)
    } catch {
        return String(props.log.details)
    }
})
</script>

<template>
    <Dialog>
        <DialogTrigger as-child>
            <Button variant="outline" size="icon-sm" class="hover:bg-gray-100" title="Xem chi tiết">
                <Eye class="w-4 h-4" />
            </Button>
        </DialogTrigger>
        <DialogContent class="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
            <DialogHeader>
                <DialogTitle>Chi tiết nhật ký #{{ log.id }}</DialogTitle>
                <DialogDescription>
                    Thông tin đầy đủ của bản ghi hoạt động.
                </DialogDescription>
            </DialogHeader>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
                <div>
                    <p class="text-xs text-gray-500">Thời gian</p>
                    <p class="font-medium">{{ formatDateTime(log.createdAt) }}</p>
                </div>
                <div>
                    <p class="text-xs text-gray-500">Người thực hiện</p>
                    <p class="font-medium">{{ log.actorUsername || '-' }}<span v-if="log.actorId"> (#{{ log.actorId }})</span></p>
                </div>
                <div>
                    <p class="text-xs text-gray-500">Hành động</p>
                    <code class="bg-blue-50 text-blue-700 px-1.5 py-0.5 rounded text-xs">{{ log.action }}</code>
                </div>
                <div>
                    <p class="text-xs text-gray-500">Đối tượng</p>
                    <code class="bg-slate-100 text-slate-700 px-1.5 py-0.5 rounded text-xs">{{ log.subject }}</code>
                </div>
                <div>
                    <p class="text-xs text-gray-500">Target ID</p>
                    <p class="font-medium">{{ log.targetId || '-' }}</p>
                </div>
                <div>
                    <p class="text-xs text-gray-500">Kết quả</p>
                    <Badge :variant="log.success ? 'outline' : 'destructive'" class="font-semibold shadow-none">
                        {{ log.success ? 'Thành công' : 'Thất bại' }}
                    </Badge>
                </div>
                <div>
                    <p class="text-xs text-gray-500">IP</p>
                    <p class="font-medium">{{ log.ip || '-' }}</p>
                </div>
            </div>

            <div>
                <p class="text-xs text-gray-500 mb-1">Details</p>
                <pre class="bg-slate-950 text-slate-100 text-xs rounded-lg p-3 overflow-x-auto whitespace-pre-wrap">{{ detailsText }}</pre>
            </div>
        </DialogContent>
    </Dialog>
</template>
