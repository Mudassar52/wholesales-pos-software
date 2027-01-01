import { readAccount } from '../../common/account-cache';
import { invoiceOptions } from './statement';
import { customerPage } from '../../common/account-pages';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Query,
  Post,
  Param,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import {
  IsArray,
  ArrayUnique,
  ArrayMaxSize,
  IsIn,
  IsNumber,
  IsString,
  IsOptional,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { AuthUser } from '../../auth/auth.service';
import { CurrentUser, Page } from '../../auth/guard';
import { PrismaService } from '../../common/prisma.service';
import { RealtimeGateway } from '../../common/realtime';
import { dbDate, isoDate } from '../../common/date';
import { allocate, statement, settlement } from './statement';
class PostFunds {
  @IsUUID() id: string;
  @IsIn(['deposit', 'refund', 'use', 'payment', 'opening']) kind: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999999999999.99) amount: number;
  @IsOptional() @IsString() @MaxLength(250) memo?: string;
  @IsOptional() @IsString() date?: string;
  @IsOptional() @IsArray() @ArrayUnique() @ArrayMaxSize(500) @IsString({ each: true }) keys?: string[];
  @IsOptional() @IsString() key?: string;
}
@Controller('shops/:shopId/account')
@Page('shops')
export class FundsController {
  constructor(
    private db: PrismaService,
    private rt: RealtimeGateway,
  ) {}
  private access(u: AuthUser) {
    if (u.lockedPages.includes('udhar')) throw new ForbiddenException('Customer accounts are locked');
  }
  @Get()
  async read(
    @CurrentUser() u: AuthUser,
    @Param('shopId') shopId: string,
    @Query() q: Record<string, string>,
  ) {
    this.access(u);
    return this.db.$transaction(
      async (tx) => {
        const shop = await tx.shop.findFirstOrThrow({ where: { id: shopId, tenantId: u.tenantId } });
        if (q.view === 'Choices')
          return customerPage(
            await readAccount(tx, u.tenantId, 'customer', shopId, 'choices', () =>
              invoiceOptions(tx, u.tenantId, shopId),
            ),
            q,
            shop.name,
          );
        const data = customerPage(
          await readAccount(tx, u.tenantId, 'customer', shopId, 'full', () =>
            statement(tx, u.tenantId, shopId),
          ),
          q,
          shop.name,
        );
        const { id, name, owner, address, phone, city } = shop;
        return q.view ? { ...data, shop: { id, name, owner, address, phone, city } } : data;
      },
      { isolationLevel: 'RepeatableRead', timeout: 20000 },
    );
  }
  @Post()
  async write(@CurrentUser() u: AuthUser, @Param('shopId') shopId: string, @Body() b: PostFunds) {
    this.access(u);
    const tenantId = u.tenantId;
    const result = await this.db.$transaction((tx) => this.post(tx, u, shopId, b), { timeout: 20000 });
    await this.rt.changed(tenantId, 'Udhar', 'Order', 'Shop');
    return result;
  }
  async post(
    tx: import('@prisma/client').Prisma.TransactionClient,
    u: AuthUser,
    shopId: string,
    b: PostFunds,
  ) {
    this.access(u);
    const tenantId = u.tenantId;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
    await tx.shop.findFirstOrThrow({ where: { id: shopId, tenantId } });
    const { id, kind, amount } = b,
      date = dbDate(isoDate()),
      value = Math.round(amount * 100);
    if (kind === 'opening') {
      const date = dbDate(b.date || isoDate());
      if (date > dbDate(isoDate())) throw new BadRequestException('Choose today or an earlier date');
      await tx.udharEntry.create({
        data: {
          tenantId,
          shopId,
          id: 'opening_' + id,
          type: 'udhar',
          date,
          desc: b.memo || 'Previous balance',
          total: amount,
          udharAmt: amount,
          products: [{ name: b.memo || 'Previous balance', qty: 1, price: amount, ctn: 'OLD_UDHAR' }],
        },
      });
      return { id };
    }
    const prev = await tx.customerFund.findUnique({ where: { tenantId_id: { tenantId, id } } });
    if (prev) throw new ConflictException('Already posted. Refresh the statement.');
    const { advances, bills, sales } = await settlement(tx, tenantId, shopId);
    if ((kind === 'use' || kind === 'refund') && value > advances.balance)
      throw new BadRequestException('Insufficient advance balance');
    const applies = kind === 'use' || kind === 'payment';
    const selected = b.keys ? new Set(b.keys) : null;
    const today = isoDate();
    const eligible = bills.filter((x) => x.date <= today && x.due > 0 && (!selected || selected.has(x.key)));
    if (b.keys && (!b.keys.length || b.keys.length !== eligible.length))
      throw new BadRequestException('Selected invoices have changed. Reload the account.');
    const allocations = applies ? allocate(eligible, value, b.key) : [];
    if (applies && (value > sales.balance || allocations.reduce((n, x) => n + x.value, 0) !== value))
      throw new BadRequestException('Amount exceeds the outstanding balance');
    await tx.customerFund.create({
      data: {
        id,
        tenantId,
        shopId,
        kind,
        amount,
        memo: b.memo?.trim() || '',
        date,
        actor: u.id,
        allocations,
      },
    });
    if (applies)
      await tx.udharEntry.createMany({
        data: allocations.map((x, i) => ({
          tenantId,
          shopId,
          id: 'fund_' + id + '_' + i,
          type: 'payment',
          date,
          desc: (kind === 'use' ? 'Advance Used' : 'Payment Received') + ' · ' + x.code,
          udharAmt: -x.value / 100,
          relatedEntryId: x.key,
        })),
      });
    return { id };
  }
}
