import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  AbilityBuilder,
  createMongoAbility,
  MongoAbility,
} from '@casl/ability';
import type { MongoQuery } from '@casl/ability';
import { Role } from '../roles/entities/role.entity';

export type AppAbility = MongoAbility;

@Injectable()
export class AbilityFactory {
  constructor(
    @InjectRepository(Role)
    private rolesRepository: Repository<Role>,
  ) {}

  /**
   * Build a CASL Ability instance for a given user.
   * Loads all roles (with eager-loaded permissions) from DB based on roleIds in JWT.
   */
  async createForUser(user: {
    id: number;
    username: string;
    roles: number[];
  }): Promise<AppAbility> {
    const { can, cannot, build } = new AbilityBuilder(createMongoAbility);

    if (!user.roles || user.roles.length === 0) {
      // No roles = no permissions
      return build();
    }

    // Load full role entities with their permissions from database
    const roles = await this.rolesRepository
      .createQueryBuilder('role')
      .leftJoinAndSelect('role.permissions', 'permission')
      .where('role.id IN (:...roleIds)', { roleIds: user.roles })
      .andWhere('role.isActive = :isActive', { isActive: true })
      .getMany();

    // CASL mặc định "last rule wins". Nếu phụ thuộc thứ tự permission trong DB
    // thì rule inverted có thể bị rule thường ghi đè -> leo thang đặc quyền.
    // Vì vậy gom rule rồi áp dụng 2 lượt: can trước, cannot sau (deny-overrides).
    type Rule = {
      action: string;
      subject: string;
      conditions?: MongoQuery;
    };
    const grants: Rule[] = [];
    const denials: Rule[] = [];

    for (const role of roles) {
      for (const permission of role.permissions) {
        let conditions: MongoQuery | undefined = undefined;
        if (permission.conditions) {
          try {
            const rawCond =
              typeof permission.conditions === 'string'
                ? permission.conditions
                : JSON.stringify(permission.conditions);

            let resolvedStr = rawCond.replace(
              /"\$\{user\.id\}"/g,
              JSON.stringify(String(user.id)),
            );
            resolvedStr = resolvedStr.replace(
              /"\$\{user\.username\}"/g,
              JSON.stringify(user.username),
            );
            resolvedStr = resolvedStr.replace(
              /\$\{user\.id\}/g,
              String(user.id),
            );
            resolvedStr = resolvedStr.replace(
              /\$\{user\.username\}/g,
              String(user.username),
            );

            conditions = JSON.parse(resolvedStr) as MongoQuery;
          } catch {
            // Fail-closed: conditions hỏng thì bỏ qua rule này (deny),
            // không để permission thành không-điều-kiện (fail-open).
            continue;
          }
        }

        // Hỗ trợ nhiều action cách nhau bằng dấu phẩy
        const actions = permission.action
          .split(',')
          .map((a) => a.trim())
          .filter(Boolean);

        for (const action of actions) {
          (permission.inverted ? denials : grants).push({
            action,
            subject: permission.subject,
            conditions,
          });
        }
      }
    }

    // Apply toàn bộ quyền thường trước, sau đó mới áp dụng các rule phủ định.
    // Nhờ vậy mọi "cannot" luôn thắng, không phụ thuộc thứ tự role/permission.
    for (const rule of grants) {
      can(rule.action, rule.subject, rule.conditions);
    }
    for (const rule of denials) {
      cannot(rule.action, rule.subject, rule.conditions);
    }

    return build();
  }
}
