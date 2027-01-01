import { Post, Body, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../common/prisma.service';
import { RealtimeGateway } from '../../common/realtime';
import { dbDate, isoDate } from '../../common/date';
import { ACCOUNTS } from './accounting.service';
import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Page } from '../../auth/guard';
import { AccountingService } from './accounting.service';

@ApiTags('Accounting')
@ApiBearerAuth()
@Page('reports')
@Controller('accounting')
export class AccountingController {
  constructor(
    private db: PrismaService,
    private rt: RealtimeGateway,
    private readonly service: AccountingService,
  ) {}

  @Get('books')
  async books(@CurrentUser() u: AuthUser) {
    const tenantId = u.tenantId;
    return {
      accounts: Object.fromEntries(Object.entries(ACCOUNTS).filter(([k])=>k!=="advances"&&k!=="supplierAdvances")),
      entries: await this.db.journal.findMany({ where: { tenantId }, orderBy: { date: 'desc' }, take: 100 }),
      closing: await this.db.closing.findFirst({ where: { tenantId }, orderBy: { date: 'desc' } }),
      audit: await this.db.audit.findMany({
        where: { tenant: tenantId },
        orderBy: { id: 'desc' },
        take: 200,
      }),
    };
  }
  @Post('journal')
  async journal(@CurrentUser() u: AuthUser, @Body() b: any) {
    const { dr, cr, amount, memo, id } = b || {};
    if (
      ![dr, cr].every((k) => typeof k === 'string' && k!=='advances'&&k!=='supplierAdvances' && Object.hasOwn(ACCOUNTS, k)) ||
      dr === cr ||
      typeof memo !== 'string' ||
      !memo.trim() ||
      memo.length > 250 ||
      typeof id !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(id) ||
      !Number.isFinite(amount) ||
      amount <= 0 ||
      !/^\d{1,12}(\.\d{1,2})?$/.test(String(amount))
    )
      throw new BadRequestException('Invalid journal');
    const date = dbDate(b.date);
    await this.db.journal.create({
      data: { tenantId: u.tenantId, id, date, dr, cr, amount, memo, actor: u.id },
    });
    await this.rt.changed(u.tenantId, 'Sync');
    return { id };
  }
  @Post('close')
  async close(@CurrentUser() u: AuthUser, @Body() b: any) {
    const date = dbDate(b?.date),
      tenantId = u.tenantId;
    if (b.date >= isoDate() || b.confirm !== b.date) throw new BadRequestException('Confirm a past year end');
    await this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
      const last = await tx.closing.findFirst({ where: { tenantId }, orderBy: { date: 'desc' } });
      if (last && date <= last.date) throw new BadRequestException('Already closed');
      await tx.closing.create({ data: { tenantId, date, actor: u.id } });
    });
    await this.rt.changed(tenantId, 'Sync');
    return { id: b.date };
  }
  @Get('statements')
  statements(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.statements(u.tenantId, from, to);
  }
}

@Module({ controllers: [AccountingController], providers: [AccountingService], exports: [AccountingService] })
export class AccountingModule {}
