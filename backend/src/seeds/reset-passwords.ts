import 'dotenv/config';
import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity';
import * as bcrypt from 'bcrypt';
import { Permission } from '../permissions/entities/permission.entity';
import { Role } from '../roles/entities/role.entity';

/**
 * Script to reset all user passwords to '123456'
 *
 * Usage: npx ts-node src/seeds/reset-passwords.ts
 */

const dataSource = new DataSource({
  type: 'mysql',
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '3306', 10),
  username: process.env.DB_USERNAME || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_DATABASE || 'example_project_nestjs',
  entities: [User, Permission, Role],
  synchronize: false,
});

async function resetPasswords() {
  // Script phá hoại: reset toàn bộ password về 123456 -> chỉ chạy khi thật sự cho phép
  if (process.env.ALLOW_PASSWORD_RESET !== 'true') {
    console.error(
      '❌ Từ chối chạy: script này đặt TOÀN BỘ mật khẩu về "123456". Đặt ALLOW_PASSWORD_RESET=true nếu chắc chắn.',
    );
    process.exit(1);
  }

  console.log('🔄 Connecting to database...');
  await dataSource.initialize();
  console.log('✅ Connected.');

  const userRepository = dataSource.getRepository(User);
  const users = await userRepository.find();

  if (users.length === 0) {
    console.log('⚠️ No users found in database.');
    await dataSource.destroy();
    return;
  }

  console.log(
    `🔍 Found ${users.length} users. Generating hash for "123456"...`,
  );
  const salt = await bcrypt.genSalt();
  const hashedPassword = await bcrypt.hash('123456', salt);

  console.log('⚙️ Updating passwords...');
  for (const user of users) {
    user.password = hashedPassword;
    user.mustChangePassword = true;
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
    user.refreshToken = null;
    await userRepository.save(user);
    console.log(`✅ Updated password for user: ${user.username}`);
  }

  console.log('\n🎉 All passwords have been reset to "123456"');
  await dataSource.destroy();
}

resetPasswords().catch((error) => {
  console.error('❌ Reset failed:', error);
  process.exit(1);
});
