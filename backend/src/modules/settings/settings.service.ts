import { Injectable } from '@nestjs/common';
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
    const data = { ...((await this.get(u)) as object), ...pick(body, BUSINESS_KEYS) };
    await this.prisma.businessSettings.upsert({
      where: { tenantId: u.tenantId }, create: { tenantId: u.tenantId, data }, update: { data },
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
