import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Permission } from './entities/permission.entity';
import { Role } from '../roles/entities/role.entity';
import { CreatePermissionDto } from './dto/create-permission.dto';
import { UpdatePermissionDto } from './dto/update-permission.dto';
import { escapeLike } from '../utils/sanitize';
import { AuditService } from '../audit/audit.service';
import type { JwtUser } from '../auth/interfaces/authenticated-request.interface';

/** MySQL driver error có errno/code; catch variable không được type sẵn. */
function getDatabaseError(error: unknown): { errno?: number; code?: string } {
  if (typeof error !== 'object' || error === null) return {};
  return error;
}

@Injectable()
export class PermissionsService {
  constructor(
    @InjectRepository(Permission)
    private permissionsRepository: Repository<Permission>,
    @InjectRepository(Role)
    private rolesRepository: Repository<Role>,
    private readonly auditService: AuditService,
  ) {}

  async create(
    createPermissionDto: CreatePermissionDto,
    currentUser?: JwtUser,
  ) {
    await this.assertPermissionAllowed(createPermissionDto, currentUser);
    const permission = this.permissionsRepository.create(createPermissionDto);
    const saved = await this.permissionsRepository.save(permission);
    await this.auditService.log({
      actorId: currentUser?.id,
      actorUsername: currentUser?.username,
      action: 'create',
      subject: 'Permission',
      targetId: saved.id,
      details: {
        action: saved.action,
        subject: saved.subject,
        inverted: saved.inverted,
      },
    });
    return saved;
  }

  async findAll(query?: {
    name?: string;
    action?: string;
    subject?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const rawPage = Number(query?.page ?? 1);
    const rawLimit = Number(query?.limit ?? 10);
    const page = Number.isFinite(rawPage)
      ? Math.max(1, Math.floor(rawPage))
      : 1;
    const limit = Number.isFinite(rawLimit)
      ? Math.min(100, Math.max(1, Math.floor(rawLimit)))
      : 10;
    const skip = (page - 1) * limit;

    const queryBuilder =
      this.permissionsRepository.createQueryBuilder('permission');

    if (query?.search) {
      const searchPattern = `%${escapeLike(query.search).slice(0, 100)}%`;
      queryBuilder.where(
        "(permission.name LIKE :search ESCAPE '!' OR permission.action LIKE :search ESCAPE '!' OR permission.subject LIKE :search ESCAPE '!' )",
        { search: searchPattern },
      );
    } else {
      if (query?.name) {
        queryBuilder.andWhere("permission.name LIKE :name ESCAPE '!'", {
          name: `%${escapeLike(query.name).slice(0, 100)}%`,
        });
      }
      if (query?.action) {
        queryBuilder.andWhere("permission.action LIKE :action ESCAPE '!'", {
          action: `%${escapeLike(query.action).slice(0, 50)}%`,
        });
      }
      if (query?.subject) {
        queryBuilder.andWhere("permission.subject LIKE :subject ESCAPE '!'", {
          subject: `%${escapeLike(query.subject).slice(0, 100)}%`,
        });
      }
    }

    // Sắp xếp ưu tiên:
    // 1. subject = 'all' và action = 'manage'
    // 2. subject = 'all' và action = 'read'
    // 3. các subject = 'all' khác
    // 4. Sắp xếp theo subject (A-Z)
    const [items, total] = await queryBuilder
      .orderBy(
        `CASE 
          WHEN permission.subject = 'all' AND permission.action = 'manage' THEN 1
          WHEN permission.subject = 'all' AND (permission.action = 'read' OR permission.action LIKE '%read%') THEN 2
          WHEN permission.subject = 'all' THEN 3
          ELSE 4 
        END`,
        'ASC',
      )
      .addOrderBy('permission.subject', 'ASC')
      .addOrderBy('permission.action', 'ASC')
      .skip(skip)
      .take(limit)
      .getManyAndCount();

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  async findOne(id: number) {
    const permission = await this.permissionsRepository.findOneBy({ id });
    if (!permission) {
      throw new NotFoundException(`Permission #${id} not found`);
    }
    return permission;
  }

  async update(
    id: number,
    updatePermissionDto: UpdatePermissionDto,
    currentUser?: JwtUser,
  ) {
    const permission = await this.findOne(id);
    const merged = { ...permission, ...updatePermissionDto };
    await this.assertPermissionAllowed(merged, currentUser);
    Object.assign(permission, updatePermissionDto);
    const saved = await this.permissionsRepository.save(permission);
    await this.auditService.log({
      actorId: currentUser?.id,
      actorUsername: currentUser?.username,
      action: 'update',
      subject: 'Permission',
      targetId: saved.id,
      details: {
        action: saved.action,
        subject: saved.subject,
        inverted: saved.inverted,
      },
    });
    return saved;
  }

  async remove(id: number, currentUser?: JwtUser) {
    const permission = await this.findOne(id);
    try {
      const removed = await this.permissionsRepository.remove(permission);
      await this.auditService.log({
        actorId: currentUser?.id,
        actorUsername: currentUser?.username,
        action: 'delete',
        subject: 'Permission',
        targetId: id,
        details: { action: permission.action, subject: permission.subject },
      });
      return removed;
    } catch (error) {
      const dbError = getDatabaseError(error);
      if (dbError.errno === 1451 || dbError.code === 'ER_ROW_IS_REFERENCED_2') {
        throw new ConflictException(
          'Không thể xóa quyền này vì đang được gắn với một hoặc nhiều vai trò. Vui lòng gỡ quyền này khỏi các vai trò trước khi thực hiện xóa.',
        );
      }
      throw error;
    }
  }

  /**
   * Get all unique actions that exist in the code
   */
  getAvailableActions(): string[] {
    const standardActions = [
      'view',
      'manage',
      'create',
      'read',
      'update',
      'delete',
    ];

    return standardActions;
  }

  /**
   * Get all unique subjects that exist in the code
   */
  getAvailableSubjects(): string[] {
    const standardSubjects = ['all', 'User', 'Role', 'Permission', 'AuditLog'];

    return standardSubjects;
  }

  private async assertPermissionAllowed(
    dto: { action?: string; subject?: string; conditions?: unknown },
    currentUser?: JwtUser,
  ): Promise<void> {
    const actions = String(dto.action ?? '')
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean);
    const allowedActions = new Set([
      'view',
      'manage',
      'create',
      'read',
      'update',
      'delete',
    ]);
    const allowedSubjects = new Set([
      'all',
      'User',
      'Role',
      'Permission',
      'AuditLog',
    ]);
    if (actions.length === 0 || !actions.every((a) => allowedActions.has(a))) {
      throw new BadRequestException('Action không hợp lệ');
    }
    if (!dto.subject || !allowedSubjects.has(dto.subject)) {
      throw new BadRequestException('Subject không hợp lệ');
    }
    if (dto.conditions !== undefined && dto.conditions !== null) {
      // API hiện chỉ kiểm tra action/subject, không đánh giá conditions theo
      // từng bản ghi -> từ chối tạo mới để tránh hiểu nhầm là có row-level ACL.
      throw new BadRequestException(
        'Conditions chưa được hỗ trợ (chưa có kiểm tra theo từng bản ghi). Vui lòng để trống.',
      );
    }
    // manage/all là quyền tối cao -> chỉ super_admin
    const isElevated = actions.includes('manage') || dto.subject === 'all';
    if (isElevated && currentUser && !(await this.isSuperAdmin(currentUser))) {
      throw new ForbiddenException(
        'Chỉ super_admin mới được tạo/sửa quyền manage/all',
      );
    }
  }

  private async isSuperAdmin(currentUser?: JwtUser): Promise<boolean> {
    if (!currentUser || !Array.isArray(currentUser.roles)) return false;
    const role = await this.rolesRepository.findOne({
      where: { name: 'super_admin' },
    });
    if (!role) return false;
    return currentUser.roles.includes(role.id);
  }
}
