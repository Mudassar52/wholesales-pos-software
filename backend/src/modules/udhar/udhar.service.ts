import { BadRequestException, Injectable } from '@nestjs/common';
import { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { plain } from '../../common/serialize';
import { RealtimeGateway } from '../../common/realtime';
import { UdharDto, UdharPatchDto } from './dto';

@Injectable()
export class UdharService {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  private view(e: any) {
    return plain({ ...e, _id: e.id, customerId: e.shopId, tenantId: undefined });
  }

  private async assertShop(tenantId: string, id: string) {
    if (!(await this.prisma.shop.findFirst({ where: { id, tenantId } }))) {
      throw new BadRequestException('Customer shop nahi mili.');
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
      SELECT "shopId", type, MAX(date) AS date,
        SUM(COALESCE(NULLIF(total, 0), "udharAmt"))::float8 AS total,
        SUM(advance)::float8 AS advance, SUM("udharAmt")::float8 AS "udharAmt"
      FROM "UdharEntry" WHERE "tenantId" = ${tenantId} GROUP BY "shopId", type`;
    return rows.map((r) => {
      const id = `sum-${r.type}-${r.shopId}`;
      return { ...r, id, _id: id, customerId: r.shopId, desc: '', products: [] };
    });
  }

  async create(u: AuthUser, { customerId, id, ...dto }: UdharDto) {
    await this.assertShop(u.tenantId, customerId);
    const key = { tenantId: u.tenantId, id: id || crypto.randomUUID() };
    const e = await this.prisma.udharEntry.upsert({
      where: { tenantId_id: key },
      create: { ...dto, ...key, shopId: customerId },
      update: {},
    });
    await this.rt.changed(u.tenantId, 'Udhar');
    return this.view(e);
  }

  async update(u: AuthUser, id: string, body: UdharPatchDto) {
    const { customerId, id: _ignored, ...dto } = body;
    if (customerId) await this.assertShop(u.tenantId, customerId);
    const e = await this.prisma.udharEntry.update({
      where: { tenantId_id: { tenantId: u.tenantId, id } },
      data: { ...dto, shopId: customerId },
    });
    await this.rt.changed(u.tenantId, 'Udhar');
    return this.view(e);
  }

  async remove(u: AuthUser, id: string) {
    await this.prisma.udharEntry.deleteMany({ where: { tenantId: u.tenantId, id } });
    await this.rt.changed(u.tenantId, 'Udhar');
    return { success: true };
  }
}
