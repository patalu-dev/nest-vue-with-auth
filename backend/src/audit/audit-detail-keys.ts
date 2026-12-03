/**
 * Danh sách key trong cột `details` được phép tìm kiếm theo từng subject.
 * Key phải lấy từ allowlist này (không nhận trực tiếp từ client) để tránh
 * JSON path injection và đảm bảo chỉ tìm đúng trường nghiệp vụ.
 */
export const AUDIT_DETAIL_SEARCH_KEYS: Record<string, string[]> = {
  Auth: ['reason'],
  User: ['username', 'rolesChanged', 'activeChanged'],
  Role: ['name'],
  Permission: ['action', 'subject', 'inverted'],
};
