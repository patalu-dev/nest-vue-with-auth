import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuditLog } from './entities/audit-log.entity';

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
  ) {}

  /**
   * Ghi audit log. Không bao giờ throw để lỗi log không làm hỏng nghiệp vụ.
   */
  async log(entry: AuditEntry): Promise<void> {
    try {
      const record = this.auditRepository.create({
        actorId: entry.actorId ?? null,
        actorUsername: entry.actorUsername ? String(entry.actorUsername).slice(0, 50) : null,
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

  async findAll(query?: {
    action?: string;
    subject?: string;
    actor?: string;
    page?: number;
    limit?: number;
  }) {
    const rawPage = Number(query?.page ?? 1);
    const rawLimit = Number(query?.limit ?? 20);
    const page = Number.isFinite(rawPage) ? Math.max(1, Math.floor(rawPage)) : 1;
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 20;

    const qb = this.auditRepository
      .createQueryBuilder('log')
      .orderBy('log.id', 'DESC')
      .take(limit)
      .skip((page - 1) * limit);

    if (query?.action) {
      qb.andWhere('log.action = :action', { action: query.action.slice(0, 50) });
    }
    if (query?.subject) {
      qb.andWhere('log.subject = :subject', { subject: query.subject.slice(0, 100) });
    }
    if (query?.actor) {
      qb.andWhere('log.actorUsername = :actor', { actor: query.actor.slice(0, 50) });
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
}
