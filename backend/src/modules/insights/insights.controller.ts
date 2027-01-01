import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Page } from '../../auth/guard';
import { InsightsService } from './insights.service';

@ApiTags('Dashboard & Reports')
@ApiBearerAuth()
@Controller()
export class InsightsController {
  constructor(private readonly service: InsightsService) {}

  @Page('dashboard')
  @Get('dashboard/performance')
  performance(
    @CurrentUser() u: AuthUser,
    @Query('period') period?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.service.performance(u, period, from, to);
  }
  @Page('dashboard')
  @Get('dashboard/stats')
  dashboard(@CurrentUser() u: AuthUser) {
    return this.service.dashboard(u);
  }

  @Page('reports')
  @Get('reports/summary')
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  summary(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string, @Query() query?:Record<string,string>) {
    return this.service.summary(u, from, to, query);
  }
}
