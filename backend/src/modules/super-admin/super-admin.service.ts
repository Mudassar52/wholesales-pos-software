import {dbDate,dayText} from '../../common/date';
import { Injectable, NotFoundException } from '@nestjs/common';
import { hashPassword } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { CacheService } from '../../common/cache.service';
import { isoDate, monthLabel } from '../../common/date';
import { RealtimeGateway } from '../../common/realtime';
import { AdminDto, AdminPatchDto, RenewDto, PaymentDto, PayDto, AnnouncementDto } from './dto';

const paymentView = (p: any) => ({ ...p,date:dayText(p.date), id: `PAY-${String(p.id).padStart(3, '0')}`, _id: String(p.id) });

const paymentId = (ref: string) => Number(ref.replace(/^PAY-/i, '')) || 0;

const pageOf = (page?: string, limit?: string) => ({
  page: Math.max(1, Number(page) || 1),
  limit: Math.min(1000, Math.max(1, Number(limit) || 10)),
});

const pick = (body: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(
    Object.entries(body).filter(([k, v]) => keys.includes(k) && ['string', 'number'].includes(typeof v)),
  ) as Record<string, string | number>;

@Injectable()
export class SuperAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rt: RealtimeGateway,
    private readonly cache: CacheService,
  ) {}

  private view({ passwordHash, tokenVersion, avatar, ...u }: any) {
    return { ...u,expiryDate:dayText(u.expiryDate),purchasedOn:dayText(u.purchasedOn), _id: u.id };
  }

  private async admin(id: string) {
    const a = await this.prisma.user.findFirst({ where: { id, role: 'admin' } });
    if (!a) throw new NotFoundException('Account not found.');
    return a;
  }

  async admins(q: { page?: string; limit?: string; status?: string; search?: string }) {
    const { page, limit } = pageOf(q.page, q.limit);
    const where = {
      role: 'admin',
      ...(q.status && q.status !== 'all' && { status: q.status }),
      ...(q.search && {
        OR: ['name', 'email'].map((f) => ({ [f]: { contains: q.search, mode: 'insensitive' as const } })),
      }),
    };
    const [rows, total, grouped] = await Promise.all([
      this.prisma.user.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
      this.prisma.user.count({ where }),
      this.prisma.user.groupBy({ by: ['status'], where: { role: 'admin' }, _count: true }),
    ]);
    const counts: Record<string, number> = { all: 0, Active: 0, Locked: 0, Demo: 0 };
    grouped.forEach((g) => { counts[g.status] = g._count; counts.all += g._count; });
    return { data: rows.map((r) => this.view(r)), total, page, totalPages: Math.max(1, Math.ceil(total / limit)), counts };
  }

  async create({ password, email, paymentStatus, ...dto }: AdminDto) {
    const passwordHash = await hashPassword(password);
    const u = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { ...dto,expiryDate:dto.expiryDate===undefined?undefined:dto.expiryDate?dbDate(dto.expiryDate):null,purchasedOn:dto.purchasedOn===undefined?undefined:dto.purchasedOn?dbDate(dto.purchasedOn):null,
        email: email.toLowerCase(), role: 'admin', passwordHash },
      });
      const owner = await tx.user.update({ where: { id: created.id }, data: { tenantId: created.id } });
      await tx.payment.create({
        data: {
          adminId: owner.id, shop: owner.name, email: owner.email, plan: owner.plan,
          amount: owner.monthlyFee, method: dto.paymentMethod ?? '', month: monthLabel(), date: dbDate(isoDate()),
          status: paymentStatus === 'Paid' ? 'Paid' : 'Pending',
        },
      });
      return owner;
    });
    this.rt.platformChanged('Admin', 'Payment');
    return this.view(u);
  }

  async update(id: string, { password, email, paymentStatus, ...dto }: AdminPatchDto) {
    await this.admin(id);
    const u = await this.prisma.user.update({
      where: { id },
      data: {
        ...dto,expiryDate:dto.expiryDate===undefined?undefined:dto.expiryDate?dbDate(dto.expiryDate):null,purchasedOn:dto.purchasedOn===undefined?undefined:dto.purchasedOn?dbDate(dto.purchasedOn):null,
        email: email?.toLowerCase(),
        ...(password && { passwordHash: await hashPassword(password), tokenVersion: { increment: 1 } }),
      },
    });
    if (password || dto.status === 'Locked') this.rt.disconnectTenant(id);
    await this.rt.changed(id, 'User');
    this.rt.platformChanged('Admin');
    return this.view(u);
  }

  async remove(id: string) {
    await this.admin(id);
    this.rt.disconnectTenant(id);
    await this.prisma.user.delete({ where: { id } });
    this.rt.platformChanged('Admin');
    return { success: true };
  }

  async renew(id: string, { days }: RenewDto) {
    const a = await this.admin(id);
    // Unused days are kept: extend from the later of today and the current expiry.
    const base = dayText(a.expiryDate) > isoDate() ? new Date(`${dayText(a.expiryDate)}T00:00:00`) : new Date();
    base.setDate(base.getDate() + days);
    const u = await this.prisma.user.update({
      where: { id }, data: { expiryDate: dbDate(isoDate(base)), status: 'Active' },
    });
    this.rt.platformChanged('Admin');
    return this.view(u);
  }

  async payments(q: { page?: string; limit?: string; status?: string; search?: string }) {
    const { page, limit } = pageOf(q.page, q.limit);
    const where = {
      ...(q.status && q.status !== 'all' && { status: q.status }),
      ...(q.search && {
        OR: ['shop', 'email', 'month'].map((f) => ({ [f]: { contains: q.search, mode: 'insensitive' as const } })),
      }),
    };
    const [rows, total, grouped] = await Promise.all([
      this.prisma.payment.findMany({ where, orderBy: { id: 'desc' }, skip: (page - 1) * limit, take: limit }),
      this.prisma.payment.count({ where }),
      this.prisma.payment.groupBy({ by: ['status'], _sum: { amount: true }, _count: true }),
    ]);
    const pick = (s: string) => grouped.find((g) => g.status === s);
    return {
      data: rows.map(paymentView), total, page, totalPages: Math.max(1, Math.ceil(total / limit)),
      stats: {
        totalPaid: pick('Paid')?._sum.amount ?? 0, totalPending: pick('Pending')?._sum.amount ?? 0,
        totalCount: grouped.reduce((n, g) => n + g._count, 0),
        paidCount: pick('Paid')?._count ?? 0, pendingCount: pick('Pending')?._count ?? 0,
      },
    };
  }

  async createPayment(dto: PaymentDto) {
    const admin = dto.email
      ? await this.prisma.user.findFirst({ where: { email: dto.email.toLowerCase(), role: 'admin' } })
      : null;
    const p = await this.prisma.payment.create({
      data: { ...dto, month: dto.month || monthLabel(), date: dbDate(isoDate()), adminId: admin?.id },
    });
    this.rt.platformChanged('Payment');
    return paymentView(p);
  }

  async pay(ref: string, { method }: PayDto) {
    const p = await this.prisma.payment.update({
      where: { id: paymentId(ref) }, data: { status: 'Paid', method, date: dbDate(isoDate()) },
    });
    if (p.adminId) await this.prisma.user.updateMany({ where: { id: p.adminId }, data: { feeStatus: 'Paid' } });
    this.rt.platformChanged('Payment', 'Admin');
    return paymentView(p);
  }

  async deletePayment(ref: string) {
    await this.prisma.payment.delete({ where: { id: paymentId(ref) } });
    this.rt.platformChanged('Payment');
    return { success: true };
  }

  async stats() {
    const [admins, payments] = await Promise.all([
      this.prisma.user.findMany({ where: { role: 'admin' } }),
      this.prisma.payment.findMany(),
    ]);
    const count = (s: string) => admins.filter((a) => a.status === s).length;
    const sum = (s: string) => payments.filter((p) => p.status === s).reduce((t, p) => t + p.amount, 0);
    const planStats: Record<string, number> = { Basic: 0, Premium: 0, Enterprise: 0 };
    admins.forEach((a) => { planStats[a.plan] = (planStats[a.plan] ?? 0) + 1; });
    const methodStats: Record<string, number> = { EasyPaisa: 0, JazzCash: 0, BankTransfer: 0, Unspecified: 0 };
    payments.filter((p) => p.status === 'Paid').forEach((p) => {
      const key = p.method.replace(/\s/g, '') || 'Unspecified';
      methodStats[key] = (methodStats[key] ?? 0) + p.amount;
    });
    return {
      totalLicenses: admins.length, activeShops: count('Active'), demoShops: count('Demo'), lockedShops: count('Locked'),
      unpaidAccounts: admins.filter((a) => a.feeStatus !== 'Paid').length,
      expectedMrr: admins.filter((a) => a.status === 'Active').reduce((t, a) => t + a.monthlyFee, 0),
      totalCollected: sum('Paid'), totalPending: sum('Pending'), planStats, methodStats,
    };
  }

  async billingRun() {
    const month = monthLabel();
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('billing-run'))`;
      const admins = await tx.user.findMany({ where: { role: 'admin', status: 'Active', monthlyFee: { gt: 0 } } });
      const billed = new Set(
        (await tx.payment.findMany({ where: { month } })).map((p) => p.adminId),
      );
      const due = admins.filter((a) => !billed.has(a.id));
      await tx.payment.createMany({
        data: due.map((a) => ({
          adminId: a.id, shop: a.name, email: a.email, plan: a.plan, amount: a.monthlyFee,
          month, date: dbDate(isoDate()), status: 'Pending',
        })),
      });
      await tx.user.updateMany({ where: { id: { in: due.map((a) => a.id) } }, data: { feeStatus: 'Unpaid' } });
      return due.length;
    });
    this.rt.platformChanged('Payment', 'Admin');
    return { created, month };
  }

  async health() {
    const time = async (work: () => Promise<unknown>) => {
      const start = Date.now();
      try { return { ok: (await work()) !== null, ms: Date.now() - start }; }
      catch { return { ok: false, ms: Date.now() - start }; }
    };
    return {
      database: await time(() => this.prisma.$queryRaw`SELECT 1`),
      redis: await time(async () => { await this.cache.set('health', '1', 10); return this.cache.get('health'); }),
    };
  }

  async announce({ message }: AnnouncementDto) {
    const data = { message, at: new Date().toISOString() };
    await this.prisma.platformSettings.upsert({ where: { id: 2 }, create: { id: 2, data }, update: { data } });
    return { success: true };
  }

  async revenue() {
    const rows = await this.prisma.payment.groupBy({ by: ['month', 'status'], _sum: { amount: true } });
    return rows.map((r) => ({ month: r.month, status: r.status, amount: r._sum.amount ?? 0 }));
  }
}
