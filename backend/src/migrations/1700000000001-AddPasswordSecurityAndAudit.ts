import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Bổ sung cột bảo mật cho DB đã tồn tại (idempotent) và đảm bảo bảng audit_logs
 * có mặt kể cả khi InitSchema đã được đánh dấu chạy trước đó.
 */
export class AddPasswordSecurityAndAudit1700000000001 implements MigrationInterface {
  name = 'AddPasswordSecurityAndAudit1700000000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn('users', 'mustChangePassword'))) {
      await queryRunner.query(
        'ALTER TABLE `users` ADD `mustChangePassword` tinyint NOT NULL DEFAULT 0',
      );
    }
    if (!(await queryRunner.hasColumn('users', 'failedLoginAttempts'))) {
      await queryRunner.query(
        'ALTER TABLE `users` ADD `failedLoginAttempts` int NOT NULL DEFAULT 0',
      );
    }
    if (!(await queryRunner.hasColumn('users', 'lockedUntil'))) {
      await queryRunner.query(
        'ALTER TABLE `users` ADD `lockedUntil` datetime DEFAULT NULL',
      );
    }

    if (!(await queryRunner.hasTable('audit_logs'))) {
      await queryRunner.query(`
        CREATE TABLE \`audit_logs\` (
          \`id\` int NOT NULL AUTO_INCREMENT,
          \`actorId\` int DEFAULT NULL,
          \`actorUsername\` varchar(50) DEFAULT NULL,
          \`action\` varchar(50) NOT NULL,
          \`subject\` varchar(100) NOT NULL,
          \`targetId\` varchar(100) DEFAULT NULL,
          \`success\` tinyint NOT NULL DEFAULT '1',
          \`details\` json DEFAULT NULL,
          \`ip\` varchar(64) DEFAULT NULL,
          \`createdAt\` datetime(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
          PRIMARY KEY (\`id\`),
          KEY \`IDX_audit_logs_actor\` (\`actorId\`),
          KEY \`IDX_audit_logs_action\` (\`action\`),
          KEY \`IDX_audit_logs_created\` (\`createdAt\`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
      `);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasTable('audit_logs')) {
      await queryRunner.query('DROP TABLE `audit_logs`');
    }
    if (await queryRunner.hasColumn('users', 'lockedUntil')) {
      await queryRunner.query('ALTER TABLE `users` DROP COLUMN `lockedUntil`');
    }
    if (await queryRunner.hasColumn('users', 'failedLoginAttempts')) {
      await queryRunner.query(
        'ALTER TABLE `users` DROP COLUMN `failedLoginAttempts`',
      );
    }
    if (await queryRunner.hasColumn('users', 'mustChangePassword')) {
      await queryRunner.query(
        'ALTER TABLE `users` DROP COLUMN `mustChangePassword`',
      );
    }
  }
}
