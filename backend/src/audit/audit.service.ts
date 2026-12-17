import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity';
import { Role } from '../roles/entities/role.entity';
import { User } from '../users/entities/user.entity';
import { escapeLike } from '../utils/sanitize';
import { AUDIT_DETAIL_SEARCH_KEYS } from './audit-detail-keys';
import type { JwtUser } from '../auth/interfaces/authenticated-request.interface';

export interface AuditEntry {
  actorId?: number | null;
  actorUsername?: string | null;
  action: string;
  subject: string;
  targetId?: string | number | null;
  success?: boolean;
  details?: Record<string, unknown> | null;
  ip?: string | null;
}

@Injectable()
export class AuditService {
  constructor(
    @InjectRepository(AuditLog)
    private readonly auditRepository: Repository<AuditLog>,
    @InjectRepository(Role)
    private readonly rolesRepository: Repository<Role>,
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  /**
   * Ghi audit log. Không bao giờ throw để lỗi log không làm hỏng nghiệp vụ.
   */
  async log(entry: AuditEntry): Promise<void> {
    try {
      const record = this.auditRepository.create({
        actorId: entry.actorId ?? null,
        actorUsername: entry.actorUsername
          ? String(entry.actorUsername).slice(0, 50)
          : null,
        action: String(entry.action).slice(0, 50),
        subject: String(entry.subject).slice(0, 100),
        targetId:
          entry.targetId === undefined || entry.targetId === null
            ? null
            : String(entry.targetId).slice(0, 100),
        success: entry.success ?? true,
        details: entry.details ?? null,
        ip: entry.ip ? String(entry.ip).slice(0, 64) : null,
      });
      await this.auditRepository.save(record);
    } catch (error) {
      console.error('Không ghi được audit log:', (error as Error)?.message);
    }
  }

  async findAll(
    query?: {
      search?: string;
      detailSearch?: string;
      action?: string;
      subject?: string;
      actor?: string;
      targetId?: string;
      success?: string;
      from?: string;
      to?: string;
      page?: number;
      limit?: number;
    },
    currentUser?: JwtUser,
    maxLimit = 100,
  ) {
    const rawPage = Number(query?.page ?? 1);
    const rawLimit = Number(query?.limit ?? 20);
    const page = Number.isFinite(rawPage)
      ? Math.max(1, Math.floor(rawPage))
      : 1;
    const limit = Number.isFinite(rawLimit)
      ? Math.min(maxLimit, Math.max(1, Math.floor(rawLimit)))
      : 20;

    const qb = this.auditRepository
      .createQueryBuilder('log')
      .orderBy('log.createdAt', 'DESC')
      .addOrderBy('log.id', 'DESC')
      .take(limit)
      .skip((page - 1) * limit);

    // Ẩn nhật ký liên quan tới super_admin nếu người xem không phải super_admin
    if (currentUser) {
      const saInfo = await this.getSuperAdminScope();
      if (saInfo.roleId && !currentUser.roles.includes(saInfo.roleId)) {
        if (saInfo.userIds.length > 0) {
          qb.andWhere(
            '(log.actorId IS NULL OR log.actorId NOT IN (:...saUserIds))',
            { saUserIds: saInfo.userIds },
          );
          qb.andWhere(
            '(log.subject != :userSubject OR log.targetId IS NULL OR log.targetId NOT IN (:...saUserIdStrs))',
            {
              userSubject: 'User',
              saUserIdStrs: saInfo.userIds.map(String),
            },
          );
        }
        qb.andWhere(
          '(log.subject != :roleSubject OR log.targetId IS NULL OR log.targetId != :saRoleIdStr)',
          {
            roleSubject: 'Role',
            saRoleIdStr: String(saInfo.roleId),
          },
        );
      }
    }

    if (query?.search) {
      const pattern = `%${escapeLike(query.search).slice(0, 100)}%`;
      qb.andWhere(
        "(log.actorUsername LIKE :search ESCAPE '!' OR log.action LIKE :search ESCAPE '!' OR log.subject LIKE :search ESCAPE '!' OR log.targetId LIKE :search ESCAPE '!')",
        { search: pattern },
      );
    }
    if (query?.detailSearch) {
      // Chỉ tìm trong các key được cấu hình cho subject đang chọn.
      if (!query.subject) {
        throw new BadRequestException(
          'Cần chọn đối tượng (subject) để tìm trong chi tiết',
        );
      }
      const keys = AUDIT_DETAIL_SEARCH_KEYS[query.subject];
      if (!keys || keys.length === 0) {
        throw new BadRequestException(
          'Đối tượng (subject) không hỗ trợ tìm kiếm chi tiết',
        );
      }
      const detailPattern = `%${escapeLike(query.detailSearch).slice(0, 100)}%`;
      const conditions = keys.map(
        (key) =>
          `JSON_UNQUOTE(JSON_EXTRACT(log.details, '$."${key}"')) LIKE :detailSearch ESCAPE '!'`,
      );
      qb.andWhere(`(${conditions.join(' OR ')})`, {
        detailSearch: detailPattern,
      });
    }
    if (query?.action) {
      qb.andWhere('log.action = :action', {
        action: query.action.slice(0, 50),
      });
    }
    if (query?.subject) {
      qb.andWhere('log.subject = :subject', {
        subject: query.subject.slice(0, 100),
      });
    }
    if (query?.actor) {
      qb.andWhere('log.actorUsername = :actor', {
        actor: query.actor.slice(0, 50),
      });
    }
    if (query?.targetId) {
      qb.andWhere('log.targetId = :targetId', {
        targetId: query.targetId.slice(0, 100),
      });
    }
    if (query?.success === 'true' || query?.success === 'false') {
      qb.andWhere('log.success = :success', {
        success: query.success === 'true',
      });
    }
    if (query?.from) {
      const from = new Date(query.from);
      if (!Number.isNaN(from.getTime())) {
        qb.andWhere('log.createdAt >= :from', { from });
      }
    }
    if (query?.to) {
      const to = new Date(query.to);
      if (!Number.isNaN(to.getTime())) {
        qb.andWhere('log.createdAt <= :to', { to });
      }
    }

    const [items, total] = await qb.getManyAndCount();
    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  // Export dùng chung filter với findAll nhưng có trần riêng 5000 bản ghi.
  async exportAll(
    query?: {
      search?: string;
      detailSearch?: string;
      action?: string;
      subject?: string;
      actor?: string;
      targetId?: string;
      success?: string;
      from?: string;
      to?: string;
    },
    currentUser?: JwtUser,
  ) {
    const result = await this.findAll(
      { ...(query ?? {}), page: 1, limit: 5000 },
      currentUser,
      5000,
    );
    return { items: result.items, total: result.total };
  }

  async findOne(id: number, currentUser?: JwtUser) {
    const log = await this.auditRepository.findOne({ where: { id } });
    if (!log) {
      throw new NotFoundException(`Audit log #${id} not found`);
    }
    if (currentUser) {
      const saInfo = await this.getSuperAdminScope();
      if (saInfo.roleId && !currentUser.roles.includes(saInfo.roleId)) {
        const isSaActor =
          log.actorId !== null && saInfo.userIds.includes(log.actorId);
        const isSaUserTarget =
          log.subject === 'User' &&
          log.targetId !== null &&
          saInfo.userIds.map(String).includes(log.targetId);
        const isSaRoleTarget =
          log.subject === 'Role' && log.targetId === String(saInfo.roleId);
        if (isSaActor || isSaUserTarget || isSaRoleTarget) {
          throw new ForbiddenException(
            'Chỉ super_admin mới được xem nhật ký liên quan đến super_admin',
          );
        }
      }
    }
    return log;
  }

  private async getSuperAdminScope(): Promise<{
    roleId: number | null;
    userIds: number[];
  }> {
    const saRole = await this.rolesRepository.findOne({
      where: { name: 'super_admin' },
    });
    if (!saRole) {
      return { roleId: null, userIds: [] };
    }
    const saUsers = await this.usersRepository
      .createQueryBuilder('u')
      .withDeleted()
      .innerJoin('u.roles', 'r', 'r.id = :saId', { saId: saRole.id })
      .select('u.id', 'id')
      .getRawMany<{ id: number }>();
    return {
      roleId: saRole.id,
      userIds: saUsers.map((u) => Number(u.id)),
    };
  }
}
