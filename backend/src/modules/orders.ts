// Orders (stock + credit ledger are updated in the same transaction) and the udhar ledger.
import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Injectable, Module,
  NotFoundException, Param, Patch, Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, PartialType } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize, IsArray, IsIn, IsInt, IsNotEmpty, IsNumber, IsOptional, IsString, Min, ValidateNested,
} from 'class-validator';
import { AuthUser } from '../auth/auth.service';
import { CurrentUser, Roles } from '../auth/guard';
import { PrismaService, isoDate, plain, prettyDate, prettyTime } from '../common/core';
import { RealtimeGateway } from '../common/realtime';

const STATUSES = ['pending', 'approved', 'dispatched', 'completed', 'cancelled'];

export class OrderLineDto {
  @IsString() @IsNotEmpty() name: string;
  @Type(() => Number) @IsInt() @Min(1) qty: number;
  @Type(() => Number) @IsNumber() @Min(0) price: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) ctn?: number;
}

export class OrderDto {
  @IsOptional() @IsString() customer?: string;
  @IsOptional() @IsString() shop?: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsString() salesman?: string;
  @IsOptional() @IsIn(['Paid', 'Udaar']) payment?: string;
  @IsOptional() @Type(() => Number) @IsNumber() @Min(0) advance?: number;
  @IsOptional() @IsIn(STATUSES) status?: string;
  @IsOptional() @IsIn(['retail', 'wholesale']) priceMode?: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => OrderLineDto)
  products: OrderLineDto[];
}
class OrderPatchDto extends PartialType(OrderDto) {}

type Tx = Prisma.TransactionClient;
type OrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }>;
const withItems = { items: true } as const;

@Injectable()
class OrdersService {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  view(o: OrderWithItems, emails: Map<string, string>, user: AuthUser) {
    const total = o.total.toNumber();
    const advance = o.advance.toNumber();
    return {
      id: o.code, _id: o.id, backendId: o.code,
      customer: o.customer, shop: o.shop, phone: o.phone, salesman: o.salesman,
      shopId: o.shopId, shopName: o.shop, shopOwner: o.customer,
      salesmanName: o.salesman, salesmanEmail: o.salesmanId ? emails.get(o.salesmanId) : undefined,
      payment: o.payment, advance, total, baki: o.payment === 'Udaar' ? Math.max(0, total - advance) : 0,
      status: o.status, priceMode: o.priceMode,
      date: prettyDate(o.createdAt), time: prettyTime(o.createdAt), createdAt: o.createdAt.getTime(),
      products: o.items.map((i) => ({
        id: i.productId, name: i.name, qty: i.qty, price: i.price.toNumber(), ctn: i.ctn,
        ...(user.role === 'admin' && { cost: i.cost.toNumber() }),
      })),
    };
  }

  private async emails(tenantId: string) {
    const rows = await this.prisma.user.findMany({
      where: { tenantId, role: 'salesman' }, select: { id: true, email: true },
    });
    return new Map(rows.map((r) => [r.id, r.email]));
  }

  async list(user: AuthUser) {
    const rows = await this.prisma.order.findMany({
      where: { tenantId: user.tenantId, ...(user.role === 'salesman' && { salesmanId: user.id }) },
      include: withItems,
      orderBy: { seq: 'asc' },
    });
    const emails = await this.emails(user.tenantId);
    return rows.map((o) => this.view(o, emails, user));
  }

  /** Serialises writes per tenant so numbering and stock stay consistent. */
  private transaction<T>(tenantId: string, work: (tx: Tx) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
      return work(tx);
    }, { timeout: 20000, maxWait: 10000 });
  }

  private async buildLines(tx: Tx, user: AuthUser, lines: OrderLineDto[], previous?: OrderWithItems) {
    const products = await tx.product.findMany({ where: { tenantId: user.tenantId } });
    const byName = new Map(products.map((p) => [p.name.toLowerCase(), p]));
    return lines.map((l) => {
      const p = byName.get(l.name.trim().toLowerCase());
      const old = previous?.items.find((i) => i.name.toLowerCase() === l.name.trim().toLowerCase());
      let price = l.price;
      if (user.role === 'salesman') {
        // Order takers cannot choose prices.
        if (!p) throw new BadRequestException(`Product "${l.name}" nahi mila.`);
        price = old ? old.price.toNumber() : (p.wholesale.toNumber() || p.selling.toNumber());
      }
      return {
        productId: p?.id ?? null, name: p?.name ?? l.name.trim(), qty: l.qty, price,
        cost: old?.cost.toNumber() ?? p?.purchase.toNumber() ?? 0, ctn: l.ctn ?? 0,
      };
    });
  }

  private async takeStock(tx: Tx, lines: { productId: string | null; name: string; qty: number }[]) {
    for (const l of lines) {
      if (!l.productId) continue;
      const res = await tx.product.updateMany({
        where: { id: l.productId, stock: { gte: l.qty } },
        data: { stock: { decrement: l.qty } },
      });
      if (!res.count) throw new BadRequestException(`"${l.name}" ka stock kaafi nahi hai.`);
    }
  }

  private async returnStock(tx: Tx, order: OrderWithItems) {
    for (const i of order.items) {
      if (i.productId) {
        await tx.product.updateMany({ where: { id: i.productId }, data: { stock: { increment: i.qty } } });
      }
    }
  }

  /** Keeps the ledger entry `sync_<code>` equal to the order's outstanding credit. */
  private async syncUdhar(tx: Tx, o: OrderWithItems) {
    const key = { tenantId: o.tenantId, id: `sync_${o.code}` };
    const owed = o.total.toNumber() - o.advance.toNumber();
    if (o.payment !== 'Udaar' || o.status === 'cancelled' || owed <= 0 || !o.shopId) {
      await tx.udharEntry.deleteMany({ where: key });
      return;
    }
    const data = {
      shopId: o.shopId,
      desc: `Order ${o.code}${o.salesman ? ' — ' + o.salesman : ''}`,
      products: o.items.map((i) => ({ name: i.name, qty: i.qty, price: i.price.toNumber() })),
      total: o.total, advance: o.advance, udharAmt: owed,
    };
    await tx.udharEntry.upsert({
      where: { tenantId_id: key },
      create: { ...key, ...data, type: 'udhar', date: isoDate(o.createdAt) },
      update: data,
    });
  }

  private async resolveShop(tx: Tx, tenantId: string, dto: { shop?: string; customer?: string; phone?: string; payment?: string }) {
    const name = dto.shop?.trim();
    if (!name) return null;
    const found = await tx.shop.findFirst({ where: { tenantId, name: { equals: name, mode: 'insensitive' } } });
    if (found) {
      if (found.status === 'blocked') throw new BadRequestException('Yeh shop blocked hai.');
      return found.id;
    }
    if (dto.payment !== 'Udaar') return null;
    // Credit needs a customer account to be tracked against.
    const created = await tx.shop.create({
      data: { tenantId, name, owner: dto.customer ?? '', phone: dto.phone ?? '' },
    });
    return created.id;
  }

  private sum(lines: { qty: number; price: number }[]) {
    return lines.reduce((s, l) => s + l.qty * l.price, 0);
  }

  private async after(user: AuthUser, ids: (string | null)[]) {
    await this.rt.changed(user.tenantId, 'Order', 'Product', 'Udhar', 'Shop');
    await this.rt.stockChanged(user.tenantId, ids.filter((x): x is string => !!x));
  }

  async create(user: AuthUser, dto: OrderDto) {
    const isSalesman = user.role === 'salesman';
    const status = isSalesman ? 'pending' : dto.status ?? 'pending';
    const order = await this.transaction(user.tenantId, async (tx) => {
      const { products, ...fields } = dto;
      const lines = await this.buildLines(tx, user, products);
      const total = this.sum(lines);
      if (status !== 'cancelled') await this.takeStock(tx, lines);
      const last = await tx.order.aggregate({ where: { tenantId: user.tenantId }, _max: { seq: true } });
      const seq = (last._max.seq ?? 0) + 1;
      const settings = await tx.businessSettings.findUnique({ where: { tenantId: user.tenantId } });
      const prefix = String((settings?.data as any)?.invoicePrefix || 'INV-').replace(/[^A-Za-z0-9-]/g, '') || 'INV-';
      const created = await tx.order.create({
        data: {
          ...fields,
          tenantId: user.tenantId, seq, code: `${prefix}${String(seq).padStart(3, '0')}`,
          salesman: isSalesman ? user.name : fields.salesman ?? '',
          salesmanId: isSalesman ? user.id : null,
          shopId: await this.resolveShop(tx, user.tenantId, dto),
          advance: dto.payment === 'Udaar' ? Math.min(dto.advance ?? 0, total) : 0,
          total, status,
          items: { create: lines },
        },
        include: withItems,
      });
      await this.syncUdhar(tx, created);
      return created;
    });
    await this.after(user, order.items.map((i) => i.productId));
    return this.view(order, await this.emails(user.tenantId), user);
  }

  private async find(tx: Tx, user: AuthUser, ref: string) {
    const order = await tx.order.findFirst({
      where: { tenantId: user.tenantId, OR: [{ code: ref }, { id: ref }] },
      include: withItems,
    });
    if (!order || (user.role === 'salesman' && order.salesmanId !== user.id)) {
      throw new NotFoundException('Order nahi mila.');
    }
    return order;
  }

  async update(user: AuthUser, ref: string, dto: OrderPatchDto) {
    const order = await this.transaction(user.tenantId, async (tx) => {
      const old = await this.find(tx, user, ref);
      let patch = dto;
      if (user.role === 'salesman') {
        if (old.status === 'cancelled') throw new ForbiddenException('Cancelled order edit nahi ho sakta.');
        if (dto.products && old.status !== 'pending') {
          throw new ForbiddenException('Sirf pending order ke items badal sakte hain.');
        }
        patch = { payment: dto.payment, advance: dto.advance, products: dto.products } as OrderPatchDto;
      }
      const { products, ...fields } = patch;
      const status = fields.status ?? old.status;
      const lines = products
        ? await this.buildLines(tx, user, products, old)
        : old.items.map((i) => ({
            productId: i.productId, name: i.name, qty: i.qty,
            price: i.price.toNumber(), cost: i.cost.toNumber(), ctn: i.ctn,
          }));
      const stockChanges = !!products || (status === 'cancelled') !== (old.status === 'cancelled');
      if (stockChanges) {
        if (old.status !== 'cancelled') await this.returnStock(tx, old);
        if (status !== 'cancelled') await this.takeStock(tx, lines);
      }
      const total = this.sum(lines);
      const payment = fields.payment ?? old.payment;
      const shopChanged = (fields.shop !== undefined && fields.shop !== old.shop) || (!old.shopId && payment === 'Udaar');
      const updated = await tx.order.update({
        where: { id: old.id },
        data: {
          ...fields,
          total,
          advance: payment === 'Udaar' ? Math.min(fields.advance ?? old.advance.toNumber(), total) : 0,
          ...(shopChanged && {
            shopId: await this.resolveShop(tx, user.tenantId, {
              shop: fields.shop ?? old.shop, customer: fields.customer ?? old.customer, phone: old.phone, payment,
            }),
          }),
          ...(products && { items: { deleteMany: {}, create: lines } }),
        },
        include: withItems,
      });
      await this.syncUdhar(tx, updated);
      return updated;
    });
    await this.after(user, order.items.map((i) => i.productId));
    return this.view(order, await this.emails(user.tenantId), user);
  }

  async remove(user: AuthUser, ref: string) {
    const order = await this.transaction(user.tenantId, async (tx) => {
      const old = await this.find(tx, user, ref);
      if (user.role === 'salesman' && old.status !== 'pending') {
        throw new ForbiddenException('Sirf pending order delete ho sakta hai.');
      }
      if (old.status !== 'cancelled') await this.returnStock(tx, old);
      await tx.udharEntry.deleteMany({ where: { tenantId: user.tenantId, id: `sync_${old.code}` } });
      await tx.order.delete({ where: { id: old.id } });
      return old;
    });
    await this.after(user, order.items.map((i) => i.productId));
    return { success: true };
  }
}

@ApiTags('Orders') @ApiBearerAuth()
@Roles('admin', 'salesman')
@Controller('orders')
class OrdersController {
  constructor(private readonly orders: OrdersService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.orders.list(u); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() dto: OrderDto) { return this.orders.create(u, dto); }
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: OrderPatchDto) {
    return this.orders.update(u, id, dto);
  }
  @Delete(':id') remove(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.orders.remove(u, id); }
}

export class UdharDto {
  @IsOptional() @IsString() id?: string;
  @IsString() @IsNotEmpty() customerId: string;
  @IsString() date: string;
  @IsIn(['udhar', 'payment']) type: string;
  @IsOptional() @IsString() desc?: string;
  @IsOptional() @IsArray() products?: any[];
  @IsOptional() @Type(() => Number) @IsNumber() total?: number;
  @IsOptional() @Type(() => Number) @IsNumber() advance?: number;
  @IsOptional() @Type(() => Number) @IsNumber() udharAmt?: number;
  @IsOptional() @IsString() relatedEntryId?: string | null;
}
class UdharPatchDto extends PartialType(UdharDto) {}

@ApiTags('Udhar') @ApiBearerAuth()
@Controller('udhar')
class UdharController {
  constructor(private readonly prisma: PrismaService, private readonly rt: RealtimeGateway) {}

  private view(e: any) {
    return plain({ ...e, _id: e.id, customerId: e.shopId, tenantId: undefined });
  }

  private async assertShop(tenantId: string, id: string) {
    if (!(await this.prisma.shop.findFirst({ where: { id, tenantId } }))) {
      throw new BadRequestException('Customer shop nahi mili.');
    }
  }

  @Get()
  async list(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.udharEntry.findMany({
      where: { tenantId: u.tenantId }, orderBy: { createdAt: 'asc' },
    });
    return rows.map((e) => this.view(e));
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() { customerId, id, ...dto }: UdharDto) {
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

  @Patch(':id')
  async update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() body: UdharPatchDto) {
    const { customerId, id: _ignored, ...dto } = body;
    if (customerId) await this.assertShop(u.tenantId, customerId);
    const e = await this.prisma.udharEntry.update({
      where: { tenantId_id: { tenantId: u.tenantId, id } },
      data: { ...dto, shopId: customerId },
    });
    await this.rt.changed(u.tenantId, 'Udhar');
    return this.view(e);
  }

  @Delete(':id')
  async remove(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.prisma.udharEntry.deleteMany({ where: { tenantId: u.tenantId, id } });
    await this.rt.changed(u.tenantId, 'Udhar');
    return { success: true };
  }
}

@Module({ controllers: [OrdersController, UdharController], providers: [OrdersService] })
export class OrdersModule {}
