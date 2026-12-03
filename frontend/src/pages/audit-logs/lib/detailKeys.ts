/**
 * Mirror của `backend/src/audit/audit-detail-keys.ts`.
 * Dùng để hiển thị gợi ý các key sẽ tìm khi lọc theo subject.
 * Cần đồng bộ khi backend thay đổi danh sách key.
 */
export const AUDIT_DETAIL_SEARCH_KEYS: Record<string, string[]> = {
    Auth: ['reason'],
    User: ['username', 'rolesChanged', 'activeChanged'],
    Role: ['name'],
    Permission: ['action', 'subject', 'inverted'],
}
