import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Page } from '../../auth/guard';
import { AccountingService } from './accounting.service';

@ApiTags('Accounting') @ApiBearerAuth() @Page('reports')
@Controller('accounting')
export class AccountingController {
  constructor(private readonly service: AccountingService) {}

  @Get('statements')
  statements(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.statements(u.tenantId, from, to);
  }
}

@Module({ controllers: [AccountingController], providers: [AccountingService] })
export class AccountingModule {}
