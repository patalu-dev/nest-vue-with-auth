import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { InjectRepository } from '@nestjs/typeorm';
import { Role } from './entities/role.entity';
import { Repository, In } from 'typeorm';
import { Permission } from '../permissions/entities/permission.entity';
import { escapeLike } from '../utils/sanitize';
import { AuditService } from '../audit/audit.service';
import type { JwtUser } from '../auth/interfaces/authenticated-request.interface';

/** MySQL driver error có errno/code; catch variable không được type sẵn. */
function getDatabaseError(error: unknown): { errno?: number; code?: string } {
  if (typeof error !== 'object' || error === null) return {};
  return error;
}

@Injectable()
export class RolesService {
  constructor(
    @InjectRepository(Role)
    private rolesRepository: Repository<Role>,
    @InjectRepository(Permission)
    private permissionsRepository: Repository<Permission>,
    private readonly auditService: AuditService,
  ) {}

  async create(createRoleDto: CreateRoleDto, currentUser?: JwtUser) {
    const { permissionIds, ...roleData } = createRoleDto;
    const newRole = this.rolesRepository.create(roleData);

    if (permissionIds && permissionIds.length > 0) {
      const permissions = await this.permissionsRepository.findBy({
        id: In(permissionIds),
      });
      await this.assertPermissionsAssignable(permissions, currentUser);
      newRole.permissions = permissions;
    }

    try {
      const saved = await this.rolesRepository.save(newRole);
      await this.auditService.log({
        actorId: currentUser?.id,
        actorUsername: currentUser?.username,
        action: 'create',
        subject: 'Role',
        targetId: saved.id,
        details: { name: saved.name },
      });
      return saved;
    } catch (error) {
      this.handleDuplicateName(error);
    }
  }

  async findAll(
    query?: { name?: string; page?: number; limit?: number },
    currentUser?: JwtUser,
  ) {
    const rawPage = Number(query?.page ?? 1);
    const rawLimit = Number(query?.limit ?? 10);
    const page = Number.isFinite(rawPage)
      ? Math.max(1, Math.floor(rawPage))
      : 1;
    const limit = Number.isFinite(rawLimit)
      ? Math.min(100, Math.max(1, Math.floor(rawLimit)))
      : 10;
    const skip = (page - 1) * limit;

    const queryBuilder = this.rolesRepository
      .createQueryBuilder('role')
      .leftJoinAndSelect('role.permissions', 'permission');

    // 1. Tìm ID của role super_admin
    const superAdminRole = await this.rolesRepository.findOne({
      where: { name: 'super_admin' },
    });

    // 2. Kiểm tra xem user hiện tại có phải là super_admin không
    const isSuperAdmin = await this.isSuperAdmin(currentUser, superAdminRole);

    // 3. Nếu không phải super_admin, lọc bỏ role super_admin khỏi danh sách
    if (!isSuperAdmin && superAdminRole) {
      queryBuilder.andWhere('role.name != :saName', { saName: 'super_admin' });
    }

    if (query?.name) {
      queryBuilder.andWhere("role.name LIKE :name ESCAPE '!'", {
        name: `%${escapeLike(query.name).slice(0, 100)}%`,
      });
    }

    const [items, total] = await queryBuilder
      .take(limit)
      .skip(skip)
      .orderBy('role.id', 'DESC')
      .getManyAndCount();

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: number, currentUser?: JwtUser) {
    const role = await this.rolesRepository.findOne({
      where: { id },
      relations: ['permissions'],
    });
    if (!role) {
      throw new NotFoundException(`Role #${id} not found`);
    }
    if (
      role.name === 'super_admin' &&
      currentUser &&
      !(await this.isSuperAdmin(currentUser))
    ) {
      throw new ForbiddenException(
        'Chỉ super_admin mới được xem vai trò super_admin',
      );
    }
    return role;
  }

  async update(
    id: number,
    updateRoleDto: UpdateRoleDto,
    currentUser?: JwtUser,
  ) {
    const { permissionIds, ...updateData } = updateRoleDto;

    const role = await this.rolesRepository.findOne({
      where: { id },
      relations: ['permissions'],
    });

    if (!role) {
      throw new NotFoundException(`Role #${id} not found`);
    }

    if (role.name === 'super_admin') {
      if (currentUser && !(await this.isSuperAdmin(currentUser))) {
        throw new ForbiddenException(
          'Chỉ super_admin mới được sửa vai trò super_admin',
        );
      }
      if (updateData.name !== undefined && updateData.name !== 'super_admin') {
        throw new ForbiddenException('Không thể đổi tên vai trò super_admin');
      }
      if (updateData.isActive === false) {
        throw new ForbiddenException(
          'Không thể vô hiệu hóa vai trò super_admin',
        );
      }
    }

    Object.assign(role, updateData);

    if (permissionIds !== undefined) {
      if (permissionIds.length > 0) {
        const permissions = await this.permissionsRepository.findBy({
          id: In(permissionIds),
        });
        await this.assertPermissionsAssignable(permissions, currentUser);
        role.permissions = permissions;
      } else {
        role.permissions = [];
      }
    }

    try {
      const saved = await this.rolesRepository.save(role);
      await this.auditService.log({
        actorId: currentUser?.id,
        actorUsername: currentUser?.username,
        action: 'update',
        subject: 'Role',
        targetId: saved.id,
        details: { name: saved.name },
      });
      return saved;
    } catch (error) {
      this.handleDuplicateName(error);
    }
  }

  async remove(id: number, currentUser?: JwtUser) {
    const target = await this.rolesRepository.findOne({ where: { id } });
    if (target?.name === 'super_admin') {
      throw new ForbiddenException('Không thể xóa vai trò super_admin');
    }
    try {
      const result = await this.rolesRepository.delete(id);
      if (result.affected === 0) {
        throw new NotFoundException(`Role #${id} không tìm thấy`);
      }
      await this.auditService.log({
        actorId: currentUser?.id,
        actorUsername: currentUser?.username,
        action: 'delete',
        subject: 'Role',
        targetId: id,
      });
      return { message: 'Xóa vai trò thành công' };
    } catch (error) {
      // Check for foreign key constraint violation (MySQL 1451)
      const dbError = getDatabaseError(error);
      if (dbError.errno === 1451 || dbError.code === 'ER_ROW_IS_REFERENCED_2') {
        throw new ConflictException(
          'Không thể xóa vai trò này vì đang có người dùng sử dụng. Vui lòng gỡ vai trò khỏi tất cả người dùng trước khi thực hiện xóa.',
        );
      }
      throw error;
    }
  }

  private async assertPermissionsAssignable(
    permissions: Permission[],
    currentUser?: JwtUser,
  ): Promise<void> {
    if (!currentUser) return;
    const hasElevated = permissions.some((p) => {
      const actions = String(p.action ?? '')
        .split(',')
        .map((a) => a.trim());
      return actions.includes('manage') || p.subject === 'all';
    });
    if (hasElevated && !(await this.isSuperAdmin(currentUser))) {
      throw new ForbiddenException(
        'Chỉ super_admin mới được gán quyền manage/all cho vai trò',
      );
    }
  }

  private async isSuperAdmin(
    currentUser?: JwtUser,
    superAdminRole?: Role | null,
  ): Promise<boolean> {
    if (!currentUser || !Array.isArray(currentUser.roles)) return false;
    const role =
      superAdminRole ??
      (await this.rolesRepository.findOne({ where: { name: 'super_admin' } }));
    if (!role) return false;
    return currentUser.roles.includes(role.id);
  }

  // Trùng tên vai trò (unique) -> 409 thay vì 500
  private handleDuplicateName(error: unknown): never {
    const dbError = getDatabaseError(error);
    if (dbError.errno === 1062 || dbError.code === 'ER_DUP_ENTRY') {
      throw new ConflictException(
        'Tên vai trò đã tồn tại, vui lòng chọn tên khác',
      );
    }
    throw error;
  }
}
