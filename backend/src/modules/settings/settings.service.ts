import { BadRequestException, Injectable } from '@nestjs/common';
import { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { RealtimeGateway } from '../../common/realtime';

const BUSINESS_KEYS = [
  'businessName', 'ownerName', 'ownerPhone', 'ownerName2', 'ownerPhone2', 'businessPhone', 'businessEmail',
  'businessAddress', 'ntn', 'strn', 'currency', 'financialYearStart', 'invoicePrefix', 'invoiceTax',
  'invoiceHeaderText', 'invoiceFooter', 'brandName', 'logoSrc', 'openingCash', 'openingStock',
];

const pick = (body: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(
    Object.entries(body).filter(([k, v]) => keys.includes(k) && ['string', 'number'].includes(typeof v)),
  ) as Record<string, string | number>;

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  async get(u: AuthUser) {
    return (await this.prisma.businessSettings.findUnique({ where: { tenantId: u.tenantId } }))?.data ?? {};
  }

  async save(u: AuthUser, body: Record<string, unknown>) {
    const patch = pick(body, BUSINESS_KEYS);
    for (const key of ['openingCash', 'openingStock']) {
      if (!(key in body)) continue;
      if (!/^\d{1,12}(\.\d{1,2})?$/.test(String(patch[key])))
        throw new BadRequestException('Opening balances require a non-negative amount with at most two decimal places.');
      patch[key] = Number(patch[key]);
    }
    // Invoice preferences and opening balances share one JSON record.
    const data = await this.prisma.$transaction(async tx => {
      const tenantId = u.tenantId;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
      const current = await tx.businessSettings.findUnique({where:{tenantId}});
      const merged = {...(current?.data as object), ...patch};
      // A native upsert runs the BEFORE INSERT books guard even on an existing
      // row. Under the tenant lock, use UPDATE so the guard can compare OLD and NEW.
      if (current) {
        await tx.businessSettings.update({where:{tenantId},data:{data:merged}});
      } else {
        await tx.businessSettings.create({data:{tenantId,data:merged}});
      }
      return merged;
    });
    await this.rt.changed(u.tenantId, 'BusinessSettings');
    return { success: true, ...data };
  }

  async announcement() {
    return (await this.prisma.platformSettings.findUnique({ where: { id: 2 } }))?.data ?? {};
  }

  async platform() {
    return (await this.prisma.platformSettings.findUnique({ where: { id: 1 } }))?.data ?? {};
  }

  async savePlatform(body: Record<string, unknown>) {
    const data = pick(body, ['brandName', 'pageTitle', 'logoSrc']);
    await this.prisma.platformSettings.upsert({ where: { id: 1 }, create: { id: 1, data }, update: { data } });
    return { success: true };
  }
}
