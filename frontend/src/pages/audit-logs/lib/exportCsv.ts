import { request } from '@/lib/api'
import { toast } from 'vue-sonner'

interface AuditLogFilters {
    detailSearch?: string
    action?: string
    subject?: string
    success?: string
    from?: string
    to?: string
}

/**
 * Xuất nhật ký hoạt động ra file CSV theo bộ lọc hiện tại.
 */
export const exportAuditLogs = async (filters: AuditLogFilters) => {
    const toastId = toast.loading('Đang chuẩn bị dữ liệu xuất...', { position: 'top-center' })

    try {
        const queryParams = new URLSearchParams()
        if (filters.subject && filters.detailSearch) queryParams.append('detailSearch', filters.detailSearch)
        if (filters.action) queryParams.append('action', filters.action)
        if (filters.subject) queryParams.append('subject', filters.subject)
        if (filters.success) queryParams.append('success', filters.success)
        if (filters.from) queryParams.append('from', new Date(`${filters.from}T00:00:00`).toISOString())
        if (filters.to) queryParams.append('to', new Date(`${filters.to}T23:59:59.999`).toISOString())

        const response = await request(`/audit-logs/export?${queryParams.toString()}`)
        if (!response.ok) throw new Error('Không thể lấy dữ liệu xuất')

        const result = await response.json()
        const dataToExport = result.items || []

        if (dataToExport.length === 0) {
            toast.error('Không có dữ liệu để xuất', { id: toastId })
            return
        }

        // Chống CSV formula injection (OWASP): neutralize ô bắt đầu = + - @ tab/CR/LF (kể cả sau khoảng trắng)
        const csvCell = (v: any) => {
            let s = String(v ?? '')
            if (/^[\s]*[=+\-@\t\r\n]/.test(s)) s = "'" + s
            return `"${s.replace(/"/g, '""')}"`
        }

        const csvRows = [
            ['STT', 'Thời gian', 'Người thực hiện', 'Hành động', 'Đối tượng', 'Target ID', 'Kết quả', 'IP', 'Chi tiết'].join(','),
            ...dataToExport.map((item: any, index: number) => {
                const createdAt = item.createdAt ? new Date(item.createdAt).toLocaleString('vi-VN') : ''
                const details = item.details ? JSON.stringify(item.details) : ''
                return [
                    index + 1,
                    csvCell(createdAt),
                    csvCell(item.actorUsername || ''),
                    csvCell(item.action || ''),
                    csvCell(item.subject || ''),
                    csvCell(item.targetId || ''),
                    csvCell(item.success ? 'Thành công' : 'Thất bại'),
                    csvCell(item.ip || ''),
                    csvCell(details),
                ].join(',')
            }),
        ]

        const csvContent = csvRows.join('\n')
        const blob = new Blob(['\ufeff' + csvContent], { type: 'text/csv;charset=utf-8;' })
        const link = document.createElement('a')
        const url = URL.createObjectURL(blob)
        const dateStr = new Date().toISOString().split('T')[0]

        link.setAttribute('href', url)
        link.setAttribute('download', `Nhat-ky-hoat-dong-${dateStr}.csv`)
        link.style.visibility = 'hidden'
        document.body.appendChild(link)
        link.click()
        document.body.removeChild(link)
        setTimeout(() => URL.revokeObjectURL(url), 1000)

        toast.success('Xuất file thành công', { id: toastId })
    } catch (err: any) {
        toast.error('Lỗi khi xuất file, vui lòng thử lại', { id: toastId })
        if (import.meta.env.DEV) console.error('Export audit logs error:', err)
    }
}
