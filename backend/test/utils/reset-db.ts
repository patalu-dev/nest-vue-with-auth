import { DataSource } from 'typeorm';

// Thứ tự xóa: con trước, cha sau (an toàn kể cả khi FK checks tắt).
const TABLES = [
  'audit_logs',
  'role_permissions',
  'user_roles',
  'permissions',
  'roles',
  'users',
];

export async function resetDatabase(dataSource: DataSource): Promise<void> {
  await dataSource.query('SET FOREIGN_KEY_CHECKS = 0');
  try {
    for (const table of TABLES) {
      await dataSource.query(`TRUNCATE TABLE \`${table}\``);
    }
  } finally {
    await dataSource.query('SET FOREIGN_KEY_CHECKS = 1');
  }
}
