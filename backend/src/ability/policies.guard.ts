import {
  Injectable,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AbilityFactory, AppAbility } from './ability.factory';
import { CHECK_POLICIES_KEY, PolicyRule } from './check-policies.decorator';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';

@Injectable()
export class PoliciesGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private abilityFactory: AbilityFactory,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const policies = this.reflector.get<PolicyRule[]>(
      CHECK_POLICIES_KEY,
      context.getHandler(),
    );

    // If no policies are defined, allow access
    if (!policies || policies.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;

    if (!user) {
      throw new ForbiddenException('Chưa xác thực người dùng');
    }

    const ability = await this.abilityFactory.createForUser(user);

    for (const policy of policies) {
      // Resolve subject: if it's a class (Function), get its name as string
      const subject =
        typeof policy.subject === 'function'
          ? policy.subject.name
          : policy.subject;

      if (!ability.can(policy.action, subject)) {
        throw new ForbiddenException(
          `Bạn không có quyền "${policy.action}" trên "${subject}"`,
        );
      }

      // CASL bỏ qua conditions khi subject là string -> nếu rule quyết định
      // có conditions thì fail-closed thay vì cấp quyền vô điều kiện.
      if (this.hasUnsupportedConditions(ability, policy.action, subject)) {
        throw new ForbiddenException(
          `Quyền "${policy.action}" trên "${subject}" yêu cầu điều kiện đối tượng (chưa được hỗ trợ)`,
        );
      }
    }

    return true;
  }

  private hasUnsupportedConditions(
    ability: AppAbility,
    action: string,
    subject: string,
  ): boolean {
    const rules = ability.rules as Array<{
      action: string | string[];
      subject: string | string[];
      conditions?: unknown;
    }>;

    let lastMatchingRule: (typeof rules)[number] | undefined;
    for (const rule of rules) {
      const actions = Array.isArray(rule.action) ? rule.action : [rule.action];
      const subjects = Array.isArray(rule.subject)
        ? rule.subject
        : [rule.subject];
      const actionMatch =
        actions.includes('manage') || actions.includes(action);
      const subjectMatch =
        subjects.includes('all') || subjects.includes(subject);
      if (actionMatch && subjectMatch) {
        lastMatchingRule = rule;
      }
    }

    return (
      lastMatchingRule?.conditions !== undefined &&
      lastMatchingRule?.conditions !== null
    );
  }
}
