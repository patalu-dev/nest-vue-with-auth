import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PoliciesGuard } from '../ability/policies.guard';
import { CheckPolicies } from '../ability/check-policies.decorator';
import { AuditService } from './audit.service';
import { QueryAuditLogDto } from './dto/query-audit-log.dto';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';

@UseGuards(JwtAuthGuard)
@Controller('audit-logs')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get()
  @UseGuards(PoliciesGuard)
  @CheckPolicies({ action: 'read', subject: 'AuditLog' })
  findAll(@Query() query: QueryAuditLogDto, @Req() req: AuthenticatedRequest) {
    return this.auditService.findAll(query, req.user);
  }

  // Khai báo trước ':id' để 'export' không bị ParseIntPipe bắt nhầm.
  @Get('export')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseGuards(PoliciesGuard)
  @CheckPolicies({ action: 'read', subject: 'AuditLog' })
  exportLogs(
    @Query() query: QueryAuditLogDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.auditService.exportAll(query, req.user);
  }

  @Get(':id')
  @UseGuards(PoliciesGuard)
  @CheckPolicies({ action: 'read', subject: 'AuditLog' })
  findOne(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.auditService.findOne(id, req.user);
  }
}
