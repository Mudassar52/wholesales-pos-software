// Super Admin (shop accounts, subscription payments, stats), demo bookings, and settings.
import {
  Body, Controller, Delete, Get, HttpCode, HttpException, Module, NotFoundException, Param,
  ParseIntPipe, Patch, Post, Query, Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray, IsEmail, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min, MinLength,
} from 'class-validator';
import { AuthUser, hashPassword } from '../auth/auth.service';
import { CurrentUser, Public, Roles } from '../auth/guard';
import { CacheService, PrismaService, isoDate, monthLabel } from '../common/core';
import { RealtimeGateway } from '../common/realtime';

export class AdminDto {
  @IsString() @IsNotEmpty() name: string;
  @IsEmail() email: string;
  @IsString() @MinLength(6) password: string;
  @IsOptional() @IsIn(['Basic', 'Premium', 'Enterprise']) plan?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) monthlyFee?: number;
  @IsOptional() @IsIn(['Active', 'Locked', 'Demo']) status?: string;
  @IsOptional() @IsIn(['Paid', 'Unpaid']) feeStatus?: string;
  @IsOptional() @IsString() expiryDate?: string;
  @IsOptional() @IsString() purchasedOn?: string;
  @IsOptional() @IsString() paymentStatus?: string;
  @IsOptional() @IsString() paymentMethod?: string;
  @IsOptional() @IsArray() @IsString({ each: true }) lockedPages?: string[];
}
class AdminPatchDto extends PartialType(AdminDto) {}
class RenewDto {
  @Type(() => Number) @IsInt() @Min(1) @Max(3650) days: number;
}
export class PaymentDto {
  @IsString() @IsNotEmpty() shop: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() plan?: string;
  @Type(() => Number) @IsInt() @Min(0) amount: number;
  @IsOptional() @IsString() method?: string;
  @IsOptional() @IsString() month?: string;
}
class PayDto {
  @IsOptional() @IsString() method?: string;
}
class BookingDto {
  @IsString() @IsNotEmpty() @MaxLength(100) name: string;
  @IsString() @IsNotEmpty() @MaxLength(30) phone: string;
  @IsOptional() @IsString() @MaxLength(150) business?: string;
  @IsOptional() @IsString() @MaxLength(80) city?: string;
  @IsOptional() @IsString() @MaxLength(40) plan?: string;
  @IsOptional() @IsString() @MaxLength(2000) message?: string;
}
class BookingStatusDto {
  @IsString() @MaxLength(30) status: string;
}

const paymentView = (p: any) => ({ ...p, id: `PAY-${String(p.id).padStart(3, '0')}`, _id: String(p.id) });
const paymentId = (ref: string) => Number(ref.replace(/^PAY-/i, '')) || 0;
const pageOf = (page?: string, limit?: string) => ({
  page: Math.max(1, Number(page) || 1),
  limit: Math.min(1000, Math.max(1, Number(limit) || 10)),
});

@ApiTags('Super Admin') @ApiBearerAuth() @Roles('super-admin')
@Controller('super-admin')
class SuperAdminController {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  private view({ passwordHash, tokenVersion, avatar, ...u }: any) {
    return { ...u, _id: u.id };
  }

  private async admin(id: string) {
    const a = await this.prisma.user.findFirst({ where: { id, role: 'admin' } });
    if (!a) throw new NotFoundException('Account nahi mila.');
    return a;
  }

  @Get('admins')
  async admins(@Query() q: { page?: string; limit?: string; status?: string; search?: string }) {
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

  @Post('admins')
  async create(@Body() { password, email, paymentStatus, ...dto }: AdminDto) {
    const passwordHash = await hashPassword(password);
    const u = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { ...dto, email: email.toLowerCase(), role: 'admin', passwordHash },
      });
      const owner = await tx.user.update({ where: { id: created.id }, data: { tenantId: created.id } });
      await tx.payment.create({
        data: {
          adminId: owner.id, shop: owner.name, email: owner.email, plan: owner.plan,
          amount: owner.monthlyFee, method: dto.paymentMethod ?? '', month: monthLabel(), date: isoDate(),
          status: paymentStatus === 'Paid' ? 'Paid' : 'Pending',
        },
      });
      return owner;
    });
    this.rt.platformChanged('Admin', 'Payment');
    return this.view(u);
  }

  @Patch('admins/:id')
  async update(@Param('id') id: string, @Body() { password, email, paymentStatus, ...dto }: AdminPatchDto) {
    await this.admin(id);
    const u = await this.prisma.user.update({
      where: { id },
      data: {
        ...dto,
        email: email?.toLowerCase(),
        ...(password && { passwordHash: await hashPassword(password), tokenVersion: { increment: 1 } }),
      },
    });
    if (password || dto.status === 'Locked') this.rt.disconnectTenant(id);
    await this.rt.changed(id, 'User');
    this.rt.platformChanged('Admin');
    return this.view(u);
  }

  @Delete('admins/:id')
  async remove(@Param('id') id: string) {
    await this.admin(id);
    this.rt.disconnectTenant(id);
    await this.prisma.user.delete({ where: { id } });
    this.rt.platformChanged('Admin');
    return { success: true };
  }

  @Post('admins/:id/renew')
  async renew(@Param('id') id: string, @Body() { days }: RenewDto) {
    const a = await this.admin(id);
    // Unused days are kept: extend from the later of today and the current expiry.
    const base = a.expiryDate > isoDate() ? new Date(`${a.expiryDate}T00:00:00`) : new Date();
    base.setDate(base.getDate() + days);
    const u = await this.prisma.user.update({
      where: { id }, data: { expiryDate: isoDate(base), status: 'Active' },
    });
    this.rt.platformChanged('Admin');
    return this.view(u);
  }

  @Get('payments')
  async payments(@Query() q: { page?: string; limit?: string; status?: string; search?: string }) {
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

  @Post('payments')
  async createPayment(@Body() dto: PaymentDto) {
    const admin = dto.email
      ? await this.prisma.user.findFirst({ where: { email: dto.email.toLowerCase(), role: 'admin' } })
      : null;
    const p = await this.prisma.payment.create({
      data: { ...dto, month: dto.month || monthLabel(), date: isoDate(), adminId: admin?.id },
    });
    this.rt.platformChanged('Payment');
    return paymentView(p);
  }

  @Patch('payments/:id/pay')
  async pay(@Param('id') ref: string, @Body() { method }: PayDto) {
    const p = await this.prisma.payment.update({
      where: { id: paymentId(ref) }, data: { status: 'Paid', method, date: isoDate() },
    });
    if (p.adminId) await this.prisma.user.updateMany({ where: { id: p.adminId }, data: { feeStatus: 'Paid' } });
    this.rt.platformChanged('Payment', 'Admin');
    return paymentView(p);
  }

  @Delete('payments/:id')
  async deletePayment(@Param('id') ref: string) {
    await this.prisma.payment.delete({ where: { id: paymentId(ref) } });
    this.rt.platformChanged('Payment');
    return { success: true };
  }

  @Get('stats')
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

  @Get('revenue')
  async revenue() {
    const rows = await this.prisma.payment.groupBy({ by: ['month', 'status'], _sum: { amount: true } });
    return rows.map((r) => ({ month: r.month, status: r.status, amount: r._sum.amount ?? 0 }));
  }
}

@ApiTags('Bookings') @ApiBearerAuth() @Roles('super-admin')
@Controller('bookings')
class BookingsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rt: RealtimeGateway,
    private readonly cache: CacheService,
  ) {}

  @Public() @Post()
  async create(@Body() dto: BookingDto, @Req() req: any) {
    if ((await this.cache.hit(`booking:${req.ip}`, 3600)) > 5) {
      throw new HttpException('Bohat zyada requests. Baad mein try karein.', 429);
    }
    await this.prisma.booking.create({ data: dto });
    this.rt.platformChanged('Booking');
    return { success: true };
  }

  @Get()
  list() {
    return this.prisma.booking.findMany({ orderBy: { createdAt: 'desc' } });
  }

  @Patch(':id') @HttpCode(200)
  update(@Param('id') id: string, @Body() dto: BookingStatusDto) {
    return this.prisma.booking.update({ where: { id }, data: dto });
  }

  @Delete(':id')
  async remove(@Param('id') id: string) {
    await this.prisma.booking.delete({ where: { id } });
    return { success: true };
  }
}

const BUSINESS_KEYS = [
  'businessName', 'ownerName', 'ownerPhone', 'ownerName2', 'ownerPhone2', 'businessPhone', 'businessEmail',
  'businessAddress', 'ntn', 'strn', 'currency', 'financialYearStart', 'invoicePrefix', 'invoiceTax',
  'invoiceHeaderText', 'invoiceFooter', 'brandName', 'logoSrc',
];
const pick = (body: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(
    Object.entries(body).filter(([k, v]) => keys.includes(k) && ['string', 'number'].includes(typeof v)),
  ) as Record<string, string | number>;

@ApiTags('Settings') @ApiBearerAuth()
@Controller()
class SettingsController {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  @Roles('admin', 'salesman') @Get('business-settings')
  async get(@CurrentUser() u: AuthUser) {
    return (await this.prisma.businessSettings.findUnique({ where: { tenantId: u.tenantId } }))?.data ?? {};
  }

  @Post('business-settings') @HttpCode(200)
  async save(@CurrentUser() u: AuthUser, @Body() body: Record<string, unknown>) {
    const data = { ...((await this.get(u)) as object), ...pick(body, BUSINESS_KEYS) };
    await this.prisma.businessSettings.upsert({
      where: { tenantId: u.tenantId }, create: { tenantId: u.tenantId, data }, update: { data },
    });
    await this.rt.changed(u.tenantId, 'BusinessSettings');
    return { success: true, ...data };
  }

  @Public() @Get('platform-settings')
  async platform() {
    return (await this.prisma.platformSettings.findUnique({ where: { id: 1 } }))?.data ?? {};
  }

  @Roles('super-admin') @Post('platform-settings') @HttpCode(200)
  async savePlatform(@Body() body: Record<string, unknown>) {
    const data = pick(body, ['brandName', 'pageTitle', 'logoSrc']);
    await this.prisma.platformSettings.upsert({ where: { id: 1 }, create: { id: 1, data }, update: { data } });
    return { success: true };
  }
}

@Module({ controllers: [SuperAdminController, BookingsController, SettingsController] })
export class PlatformModule {}
