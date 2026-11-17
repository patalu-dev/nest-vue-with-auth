import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Schema khởi tạo (idempotent). Với DB đã tồn tại, các bảng giữ nguyên;
 * migration "AddPasswordSecurityAndAudit..." sẽ bổ sung cột còn thiếu.
 */
export class InitSchema1700000000000 implements MigrationInterface {
  name = 'InitSchema1700000000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`users\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(100) NOT NULL,
        \`username\` varchar(50) NOT NULL,
        \`email\` varchar(100) DEFAULT NULL,
        \`password\` varchar(255) NOT NULL,
        \`isActive\` tinyint NOT NULL DEFAULT '1',
        \`createdAt\` datetime DEFAULT NULL,
        \`updatedAt\` datetime DEFAULT NULL,
        \`deletedAt\` datetime(6) DEFAULT NULL,
        \`refreshToken\` varchar(255) DEFAULT NULL,
        \`tokenVersion\` int NOT NULL DEFAULT '0',
        \`mustChangePassword\` tinyint NOT NULL DEFAULT '0',
        \`failedLoginAttempts\` int NOT NULL DEFAULT '0',
        \`lockedUntil\` datetime DEFAULT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IDX_c4dd678058708647766157c6e4\` (\`email\`,\`deletedAt\`),
        UNIQUE KEY \`IDX_a1e512e754ab75371cea3cb659\` (\`username\`,\`deletedAt\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`roles\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(50) NOT NULL,
        \`description\` varchar(255) DEFAULT NULL,
        \`isActive\` tinyint NOT NULL DEFAULT '1',
        \`createdAt\` datetime DEFAULT NULL,
        \`updatedAt\` datetime DEFAULT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`IDX_648e3f5447f725579d7d4ffdfb\` (\`name\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`permissions\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`name\` varchar(100) NOT NULL,
        \`action\` varchar(50) NOT NULL,
        \`subject\` varchar(100) NOT NULL,
        \`description\` varchar(255) DEFAULT NULL,
        \`inverted\` tinyint NOT NULL DEFAULT '0',
        \`createdAt\` datetime DEFAULT NULL,
        \`updatedAt\` datetime DEFAULT NULL,
        \`conditions\` json DEFAULT NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`user_roles\` (
        \`userId\` int NOT NULL,
        \`roleId\` int NOT NULL,
        PRIMARY KEY (\`userId\`,\`roleId\`),
        KEY \`IDX_472b25323af01488f1f66a06b6\` (\`userId\`),
        KEY \`IDX_86033897c009fcca8b6505d6be\` (\`roleId\`),
        CONSTRAINT \`FK_472b25323af01488f1f66a06b67\` FOREIGN KEY (\`userId\`) REFERENCES \`users\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_86033897c009fcca8b6505d6be2\` FOREIGN KEY (\`roleId\`) REFERENCES \`roles\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`role_permissions\` (
        \`roleId\` int NOT NULL,
        \`permissionId\` int NOT NULL,
        PRIMARY KEY (\`roleId\`,\`permissionId\`),
        KEY \`IDX_b4599f8b8f548d35850afa2d12\` (\`roleId\`),
        KEY \`IDX_06792d0c62ce6b0203c03643cd\` (\`permissionId\`),
        CONSTRAINT \`FK_06792d0c62ce6b0203c03643cdd\` FOREIGN KEY (\`permissionId\`) REFERENCES \`permissions\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_b4599f8b8f548d35850afa2d12c\` FOREIGN KEY (\`roleId\`) REFERENCES \`roles\` (\`id\`) ON DELETE CASCADE ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS \`audit_logs\` (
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

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS `audit_logs`');
    await queryRunner.query('DROP TABLE IF EXISTS `role_permissions`');
    await queryRunner.query('DROP TABLE IF EXISTS `user_roles`');
    await queryRunner.query('DROP TABLE IF EXISTS `permissions`');
    await queryRunner.query('DROP TABLE IF EXISTS `roles`');
    await queryRunner.query('DROP TABLE IF EXISTS `users`');
  }
}
