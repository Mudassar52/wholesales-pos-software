import { BadRequestException, Injectable } from '@nestjs/common';
import { settlement } from '../shops/statement';
import { Prisma } from '@prisma/client';
import { dbDate } from '../../common/date';
import { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { plain } from '../../common/serialize';
import { RealtimeGateway } from '../../common/realtime';
import { UdharDto, UdharPatchDto } from './dto';

@Injectable()
export class UdharService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rt: RealtimeGateway,
  ) {}

  private view(e: any) {
    return plain({ ...e, _id: e.id, customerId: e.shopId, tenantId: undefined });
  }

  private async assertShop(tenantId: string, id: string) {
    if (!(await this.prisma.shop.findFirst({ where: { id, tenantId } }))) {
      throw new BadRequestException('Customer shop not found.');
    }
  }

  private assertManual(id: string) {
    if (id.startsWith('fund_')) throw new BadRequestException('Customer account allocations are protected');
    if (id.startsWith('sync_')) throw new BadRequestException('Edit this entry through its order');
    if (id.startsWith('ret_')) {
      throw new BadRequestException('Cancel this return on the Order Returns page.');
    }
  }

  /** `customerId` returns one ledger; `view=summary` returns totals per customer instead of every entry. */
  async list(u: AuthUser, customerId?: string, view?: string) {
    if (view === 'summary' && !customerId) return this.summary(u.tenantId);
    const rows = await this.prisma.udharEntry.findMany({
      where: { tenantId: u.tenantId, ...(customerId && { shopId: customerId }) },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((e) => this.view(e));
  }

  /**
   * Two rows per customer (given and received) shaped like ledger entries, so the screen's
   * balance arithmetic gives the same result as with the full history.
   */
  private async summary(tenantId: string) {
    const rows = await this.prisma.$queryRaw<
      { shopId: string; type: string; total: number; advance: number; udharAmt: number; date: string }[]
    >`
      SELECT "shopId", type, MAX(date)::text AS date,
        SUM(COALESCE(NULLIF(total, 0), "udharAmt"))::float8 AS total,
        SUM(advance)::float8 AS advance, SUM("udharAmt")::float8 AS "udharAmt"
      FROM "UdharEntry" WHERE "tenantId" = ${tenantId} GROUP BY "shopId", type`;
    return rows.map((r) => {
      const id = `sum-${r.type}-${r.shopId}`;
      return { ...r, id, _id: id, customerId: r.shopId, desc: '', products: [] };
    });
  }

  private async validatePayment(
    tx: Prisma.TransactionClient,
    tenantId: string,
    shopId: string,
    amount: number,
    related?: string | null,
    previous = 0,
  ) {
    const a = await settlement(tx, tenantId, shopId);
    const value = Math.round(-amount * 100);
    const limit = related ? (a.bills.find((b) => b.key === related)?.due ?? -Infinity) : a.sales.balance;
    if (!Number.isSafeInteger(value) || value <= 0 || value > Math.min(limit, a.sales.balance) + previous)
      throw new BadRequestException(
        'Check the outstanding balance. Use Receive advance for additional funds.',
      );
  }
  async create(u: AuthUser, { customerId, id, ...dto }: UdharDto) {
    if (id) this.assertManual(id);
    await this.assertShop(u.tenantId, customerId);
    const key = { tenantId: u.tenantId, id: id || crypto.randomUUID() };
    const e = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${u.tenantId}))`;
      if (id) {
        const old = await tx.udharEntry.findUnique({ where: { tenantId_id: key } });
        if (old) return old;
      }
      if (dto.type === 'payment')
        await this.validatePayment(tx, u.tenantId, customerId, Number(dto.udharAmt), dto.relatedEntryId);
      else if (!(Number(dto.udharAmt) > 0)) throw new BadRequestException('Enter a positive balance');
      return tx.udharEntry.upsert({
        where: { tenantId_id: key },
        create: { ...dto, date: dbDate(dto.date), ...key, shopId: customerId },
        update: {},
      });
    });
    await this.rt.changed(u.tenantId, 'Udhar');
    return this.view(e);
  }

  async update(u: AuthUser, id: string, body: UdharPatchDto) {
    this.assertManual(id);
    const { customerId, id: _ignored, ...dto } = body;
    if (customerId) await this.assertShop(u.tenantId, customerId);
    const e = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${u.tenantId}))`;
      const old = await tx.udharEntry.findUniqueOrThrow({
        where: { tenantId_id: { tenantId: u.tenantId, id } },
      });
      if (
        (customerId && customerId !== old.shopId) ||
        (dto.type && dto.type !== old.type) ||
        (dto.relatedEntryId !== undefined && dto.relatedEntryId !== old.relatedEntryId)
      )
        throw new BadRequestException('Cannot reassign ledger entries');
      if (old.type === 'payment')
        await this.validatePayment(
          tx,
          u.tenantId,
          old.shopId,
          Number(dto.udharAmt ?? old.udharAmt),
          old.relatedEntryId,
          Math.round(-Number(old.udharAmt) * 100),
        );
      else if (dto.udharAmt !== undefined && !(dto.udharAmt > 0))
        throw new BadRequestException('Enter a positive balance');
      return tx.udharEntry.update({
        where: { tenantId_id: { tenantId: u.tenantId, id } },
        data: { ...dto, date: dto.date === undefined ? undefined : dbDate(dto.date), shopId: customerId },
      });
    });
    await this.rt.changed(u.tenantId, 'Udhar');
    return this.view(e);
  }

  async remove(u: AuthUser, id: string) {
    this.assertManual(id);
    await this.prisma.udharEntry.deleteMany({ where: { tenantId: u.tenantId, id } });
    await this.rt.changed(u.tenantId, 'Udhar');
    return { success: true };
  }
}
