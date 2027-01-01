import {orderPage} from './order-page'
import { FundsController } from '../shops/funds.controller';
import {reference} from '../../common/context';
import {dbDate,dayText} from '../../common/date';
import { CacheService } from '../../common/cache.service';
import { linesTotal, subtract } from '../../common/money';
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { isoDate, prettyDate, prettyTime } from '../../common/date';
import { RealtimeGateway } from '../../common/realtime';
import { OrderDto, OrderPatchDto, OrderLineDto } from './dto';
import { OrderQueryDto } from './query.dto';

type Tx = Prisma.TransactionClient;

type OrderWithItems = Prisma.OrderGetPayload<{ include: { items: true } }>;

const withItems = { items: true } as const;

/** Upper bound for one response; the UI tells the user when it is reached. */
const MAX_ROWS = 10000;

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rt: RealtimeGateway,
    private readonly cache: CacheService,
  ) {}

  view(o: OrderWithItems, emails: Map<string, string>, user: AuthUser, returnedCredit = 0) {
    const total = o.total.toNumber();
    const advance = o.advance.toNumber();
    return {
      warehouse:o.warehouse,id: o.code, _id: o.id, backendId: o.code,
      customer: o.customer, shop: o.shop, phone: o.phone, salesman: o.salesman,
      shopId: o.shopId, shopName: o.shop, shopOwner: o.customer,
      salesmanName: o.salesman, salesmanEmail: o.salesmanId ? emails.get(o.salesmanId) : undefined,
      payment: o.payment, advance, total, returnedCredit,
      baki: o.payment === 'Udaar' ? Math.max(0, subtract(subtract(total, advance), returnedCredit)) : 0,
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

  /**
   * Returns a bounded slice of history, oldest first. Years of invoices are never sent at once:
   * default is the last 30 days; `search` looks through all history; `shopId` / `salesmanId`
   * give one customer's or order taker's records.
   */
  list(user: AuthUser, q: OrderQueryDto = {}) {
    const key = `orders:${user.role === 'salesman' ? user.id : 'admin'}:${JSON.stringify(q)}`;
    return this.cache.remember(user.tenantId, key, () => this.load(user, q));
  }

  async page(user:AuthUser,q:Record<string,string>){
    if(!['admin','salesman'].includes(user.role))throw new ForbiddenException()
    const result=await orderPage(this.prisma,user.tenantId,q,user.role==='salesman'?user.id:undefined)
    if(result.items)return result
    const {ids,total,stats}=result as {ids:string[],total:number,stats:Record<string,number>}
    const items=ids.length?await this.load(user,{},ids):[]
    return {items:items.sort((a,b)=>ids.indexOf(a._id)-ids.indexOf(b._id)),total,stats}
  }
  private async load(user: AuthUser, q: OrderQueryDto,ids?:string[]) {
    const isSalesman = user.role === 'salesman';
    const since = new Date(Date.now() - (q.days ?? (isSalesman ? 90 : 30)) * 86400000);
    const where: Prisma.OrderWhereInput = { tenantId: user.tenantId };
    if (isSalesman) where.salesmanId = user.id;
    else if (q.salesmanId) where.salesmanId = q.salesmanId;
    if (q.shopId) where.shopId = q.shopId;

    if(ids)where.id={in:ids};else if (q.search) {
      const contains = { contains: q.search, mode: 'insensitive' as const };
      where.OR = [{ code: contains }, { shop: contains }, { customer: contains }, { phone: contains }];
    } else if (isSalesman) {
      // Unpaid credit stays visible however old it is, so it can still be collected.
      where.OR = [{ createdAt: { gte: since } }, { payment: 'Udaar', status: { not: 'cancelled' } }];
    } else if (!q.shopId && !q.salesmanId) {
      where.createdAt = { gte: since };
    }

    const rows = await this.prisma.order.findMany({
      where, include: withItems, orderBy: { createdAt: 'desc' }, take: q.search ? 500 : MAX_ROWS,
    });
    const emails = await this.emails(user.tenantId);
    const credits = await this.prisma.$queryRaw<{ orderId: string; credit: number }[]>`
      SELECT r."orderId", SUM(r.total - r."cashRefund" - COALESCE(f.amount,0))::float8 AS credit
      FROM "SalesReturn" r LEFT JOIN "CustomerFund" f
      ON f."tenantId" = r."tenantId" AND f.id = 'return:' || r.id AND f.kind = 'credit'
      WHERE r."tenantId" = ${user.tenantId} ${ids?Prisma.sql`AND r."orderId" IN (${Prisma.join(ids)})`:Prisma.empty} GROUP BY r."orderId"`;
    const creditOf = new Map(credits.map((c) => [c.orderId, c.credit]));
    const linked = await this.prisma.udharEntry.groupBy({by:['relatedEntryId'],where:{tenantId:user.tenantId,type:'payment',relatedEntryId:ids?{in:rows.map(r=>'sync_'+r.code)}:{startsWith:'sync_'},NOT:{id:{startsWith:'ret_'}}},_sum:{udharAmt:true}})
    const paid=new Map(linked.map(r=>[r.relatedEntryId,-Number(r._sum.udharAmt)]))
    const assigned = new Set(isSalesman ? (await this.prisma.operation.findMany({where:{tenantId:user.tenantId,kind:'Issue',ref:{in:rows.map(r=>r.id)}},select:{ref:true}})).map(e=>e.ref) : []);
    return rows.reverse().map(o=>{const v=this.view(o,emails,user,creditOf.get(o.id));const settled=paid.get('sync_'+o.code)||0;return {...v,assigned:assigned.has(o.id),settled,baki:o.status==='cancelled'?0:Math.max(0,subtract(v.baki,settled))}});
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
        if (!p) throw new BadRequestException(`Product "${l.name}" not found.`);
        price = old ? old.price.toNumber() : (p.wholesale.toNumber() || p.selling.toNumber());
      }
      return {
        productId: p?.id ?? null, name: p?.name ?? l.name.trim(), qty: l.qty, price,
        cost: old?.cost.toNumber() ?? p?.purchase.toNumber() ?? 0, ctn: l.ctn ?? 0,
      };
    });
  }

  private async takeStock(tx: Tx,warehouse:string, lines: { productId: string | null; name: string; qty: number }[]) {
    const ids = lines.flatMap(l => l.productId ? [l.productId] : []);
    const bins = await tx.lot.groupBy({
      by:['productId'],where:{productId:{in:ids},warehouse,qty:{gt:0},
        OR:[{expiry:null},{expiry:{gte:dbDate(isoDate())}}]},_sum:{qty:true}
    });
    const available = new Map(bins.map(b => [b.productId,b._sum.qty || 0]));
    await tx.$executeRaw`SELECT set_config('pos.sale','yes',true)`;
    for (const l of lines) {
      if (!l.productId) continue;
      const units = available.get(l.productId) || 0;
      if (units < l.qty) throw new BadRequestException(`Insufficient stock for "${l.name}". Selected warehouse has ${units} unexpired units.`);
      available.set(l.productId,units-l.qty);
      const res = await tx.product.updateMany({
        where: { id: l.productId, stock: { gte: l.qty } },
        data: { stock: { decrement: l.qty } },
      });
      if (!res.count) throw new BadRequestException(`Insufficient stock for "${l.name}".`);
    }
    await tx.$executeRaw`SELECT set_config('pos.sale','',true)`;
  }

  private async returnStock(tx: Tx, order: OrderWithItems) {
    for (const i of order.items) {
      if (i.productId) {
        await tx.product.updateMany({ where: { id: i.productId }, data: { stock: { increment: i.qty } } });
      }
    }
  }

  private async assertNoReturns(tx: Tx, order: OrderWithItems) {
    if(await tx.operation.count({where:{tenantId:order.tenantId,kind:'Issue',ref:order.id}}))throw new ConflictException('Invoice assigned to supply staff. Use an invoice return.');
    if(await tx.udharEntry.count({where:{tenantId:order.tenantId,relatedEntryId:'sync_'+order.code,id:{startsWith:'fund_'}}}))throw new ConflictException('This bill has customer allocations.');
    if (await tx.salesReturn.count({ where: { tenantId: order.tenantId, orderId: order.id } })) {
      throw new ConflictException('Cancel the return linked to this invoice first.');
    }
  }

  /** Keeps the ledger entry `sync_<code>` equal to the order's outstanding credit. */
  private async syncUdhar(tx: Tx, o: OrderWithItems) {
    const key = { tenantId: o.tenantId, id: `sync_${o.code}` };
    const owed = subtract(o.total.toNumber(), o.advance.toNumber());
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
      create: { ...key, ...data, type: 'udhar', date: dbDate(isoDate(o.createdAt)) },
      update: data,
    });
  }

  private async resolveShop(tx: Tx, tenantId: string, dto: { shop?: string; customer?: string; phone?: string; payment?: string }) {
    const name = dto.shop?.trim();
    if (!name && dto.payment === 'Udaar') throw new BadRequestException('Select a customer for credit sales.');
    if (!name) return null;
    const found = await tx.shop.findFirst({ where: { tenantId, name: { equals: name, mode: 'insensitive' } } });
    if (found) {
      if (found.status === 'blocked') throw new BadRequestException('Shop blocked.');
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
    return linesTotal(lines);
  }

  private async after(user: AuthUser, ids: (string | null)[]) {
    await this.rt.changed(user.tenantId, 'Order', 'Product', 'Udhar', 'Shop');
    await this.rt.stockChanged(user.tenantId, ids.filter((x): x is string => !!x));
  }

  async create(user: AuthUser, dto: OrderDto) {
    const isSalesman = user.role === 'salesman';
    const status = isSalesman ? 'pending' : dto.status ?? 'pending';
    const order = await this.transaction(user.tenantId, async (tx) => {
      const { products, overrideReason, ...fields } = dto;
      const lines = await this.buildLines(tx, user, products);
      const total = this.sum(lines);
      const last = await tx.order.aggregate({ where: { tenantId: user.tenantId }, _max: { seq: true } });
      const seq = (last._max.seq ?? 0) + 1;
      const settings = await tx.businessSettings.findUnique({ where: { tenantId: user.tenantId } });
      const prefix = String((settings?.data as any)?.invoicePrefix || 'INV-').replace(/[^A-Za-z0-9-]/g, '') || 'INV-';
      const code=prefix+String(seq).padStart(3,'0');
      const warehouse=dto.warehouse||'main';
      if(warehouse!=='main' && (user.role!=='admin'||user.lockedPages.includes('distribution')||!await tx.operation.findFirst({where:{tenantId:user.tenantId,id:warehouse,kind:'Warehouse'}})))throw new ForbiddenException('Warehouse unavailable');
      await tx.$executeRaw`SELECT set_config('pos.warehouse',${warehouse},true)`;
      await reference(tx,'Sale',code);
      if(status!=='cancelled')await this.takeStock(tx,warehouse,lines);
      if(overrideReason){
        if(user.role!=='admin'||user.lockedPages.includes('udhar')||overrideReason.trim().length<4||overrideReason.length>200)throw new ForbiddenException('Admin authorization and an explanation are required');
        await tx.$executeRaw`SELECT set_config('pos.override',${overrideReason},true)`;
        await tx.audit.create({data:{tenant:user.tenantId,actor:user.id,action:'Credit override '+code,details:overrideReason}});
      }
      const created = await tx.order.create({
        data: {
          ...fields,
          warehouse,tenantId: user.tenantId, seq, code: `${prefix}${String(seq).padStart(3, '0')}`,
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
      throw new NotFoundException('Order not found.');
    }
    return order;
  }

  async collect(user: AuthUser, ref: string, dto: { id: string; amount: number }) {
    const tenantId = user.tenantId;
    if(user.role!=='salesman'||user.lockedPages.includes('orders')) throw new ForbiddenException();
    const result=await this.transaction(tenantId,async tx=>{
      const bill=await this.find(tx,user,ref);
      if(!bill.shopId || bill.payment!=='Udaar' || bill.status==='cancelled')
        throw new BadRequestException('Select an active credit invoice.');
      if(await tx.operation.findFirst({ where:{tenantId,kind:'Issue',ref:bill.id} }))
        throw new ConflictException('Record this collection in Supply Man settlement.');
      return new FundsController(this.prisma,this.rt).post(tx,user,bill.shopId,{
        id:dto.id,amount:dto.amount,kind:'payment',keys:['sync_'+bill.code],memo:'Order taker collection · '+bill.code,
      });
    });
    await this.rt.changed(tenantId,'Order','Udhar','Shop');
    return result;
  }

  async update(user: AuthUser, ref: string, dto: OrderPatchDto) {
    const order = await this.transaction(user.tenantId, async (tx) => {
      const old = await this.find(tx, user, ref);
      await tx.$executeRaw`SELECT set_config('pos.warehouse',${old.warehouse},true)`;
      await reference(tx,'Invoice change',old.code);
      if(dto.warehouse!==undefined&&dto.warehouse!==old.warehouse)throw new BadRequestException('The original warehouse is locked.');
      let patch = dto;
      if (user.role === 'salesman') {
        if (old.status === 'cancelled') throw new ForbiddenException('Cancelled orders cannot be edited.');
        if (!dto.products && ((dto.payment && dto.payment!==old.payment) ||
            (dto.advance!==undefined && dto.advance!==Number(old.advance)))) {
          throw new ForbiddenException('Use Collect Payment to record a receipt.');
        }
        if (dto.products && old.status !== 'pending') {
          throw new ForbiddenException('Only pending order items can be edited.');
        }
        patch = { payment: dto.payment, advance: dto.advance, products: dto.products } as OrderPatchDto;
      }
      const { products, overrideReason:unusedOverride, ...fields } = patch;
      const rewrites = !!products || fields.status === 'cancelled'
        || (fields.shop !== undefined && fields.shop !== old.shop)
        || (fields.payment !== undefined && fields.payment !== old.payment);
      if (rewrites || (fields.advance!==undefined && fields.advance!==Number(old.advance))) await this.assertNoReturns(tx, old);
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
        if (status !== 'cancelled') await this.takeStock(tx,old.warehouse,lines);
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
      await tx.$executeRaw`SELECT set_config('pos.warehouse',${old.warehouse},true)`;
      await reference(tx,'Invoice change',old.code);
      if (user.role === 'salesman' && old.status !== 'pending') {
        throw new ForbiddenException('Only pending orders can be deleted.');
      }
      await this.assertNoReturns(tx, old);
      if (old.status !== 'cancelled') await this.returnStock(tx, old);
      await tx.udharEntry.deleteMany({ where: { tenantId: user.tenantId, id: `sync_${old.code}` } });
      await tx.order.delete({ where: { id: old.id } });
      return old;
    });
    await this.after(user, order.items.map((i) => i.productId));
    return { success: true };
  }
}
