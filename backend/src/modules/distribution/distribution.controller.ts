import {choices,metrics} from './lookup'
import {operational,options} from './operations'
import {reportPage} from './pages'
import { Body, Get, Post, Controller, Query, ForbiddenException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { CurrentUser, Page } from '../../auth/guard';
import { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { RealtimeGateway } from '../../common/realtime';
import { plain } from '../../common/serialize';
import { dbDate, isoDate } from '../../common/date';
import { SalesReturnsService } from '../sales-returns/sales-returns.service';
import { FundsController } from '../shops/funds.controller';
import { statementsForShops } from '../shops/statement';
import { check, cents } from '../records/supplier-account';
import { amount, word, qty } from './input';
import { cash } from './cash';
import { supply } from './supply';
import { inventory } from './warehouse';
import { AccountingService } from '../accounting/accounting.service';

@Controller('distribution')
@Page('distribution')
export class DistributionController {
  constructor(
    private db: PrismaService,
    private rt: RealtimeGateway,
    private books: AccountingService,
  ) {}
  private access(u: AuthUser) {
    if (
      [
        'products',
        'orders',
        'udhar',
        'shops',
        'suppliers',
        'reports',
        'returns',
        'loss',
        'expenses',
        'invoices',
      ].some((k) => u.lockedPages.includes(k))
    )
      throw new ForbiddenException('Full business access is required for consolidated distribution records.');
  }
  @Get('lookup')
  lookup(@CurrentUser() u: AuthUser,@Query() q: Record<string,string>) {
    this.access(u);
    return choices(this.db,u.tenantId,q);
  }
  @Get('history')
  async history(@CurrentUser() u: AuthUser, @Query() q: any) {
    this.access(u);
    const tenantId = u.tenantId,
      skip = (Math.max(1, Math.min(1000000, parseInt(q.page) || 1)) - 1) * 50;
    if (q.from && q.to) check(dbDate(q.from) <= dbDate(q.to), 'Check the date range.');
    const stamp = {
      ...(q.from ? { gte: new Date(isoDate(dbDate(q.from)) + 'T00:00:00+05:00') } : {}),
      ...(q.to ? { lt: new Date(+new Date(isoDate(dbDate(q.to)) + 'T00:00:00+05:00') + 86400000) } : {}),
    };
    const filter = { tenantId, stamp };
    const page = { orderBy: { id: 'desc' as const }, take: 51, skip };
    const data =
      q.type === 'audit'
        ? await this.db.changeLog.findMany({
            ...page,
            where: { ...filter, ...(q.entity ? { entity: word(q.entity) } : {}) },
          })
        : await this.db.stockMove.findMany({
            ...page,
            where: { ...filter, ...(q.product ? { productId: word(q.product) } : {}) },
          });
    return { rows: data.slice(0, 50), more: data.length > 50 };
  }
  @Get('analytics')
  async analytics(@CurrentUser() u: AuthUser,@Query() q:Record<string,string>){
   this.access(u)
   if(!q.from||!q.to||dbDate(q.from)>dbDate(q.to)) throw new ForbiddenException('Check dates')
   if(q.view==='book')return {book:await this.books.statements(u.tenantId,q.from,q.to)}
   const version=async()=>String((await this.db.audit.findFirst({where:{tenant:u.tenantId},orderBy:{id:'desc'},select:{id:true}}))?.id||0)
   const revision=await version()
   check(!q.revision||q.revision===revision,'Records changed. Refresh the report.')
   const data=await reportPage(this.db,u.tenantId,q)
   check(revision===await version(),'Records changed. Refresh the report.')
   return {...data,revision}
  }
  @Get('reports')
  async reports(
    @CurrentUser() u: AuthUser,
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('page') pageText?: string,
    @Query('revision') revision?: string,
  ) {
    this.access(u);
    const tenantId = u.tenantId;
    check(dbDate(from) <= dbDate(to), 'Check dates');
    const page = Number(pageText || 1);
    check(Number.isInteger(page) && page >= 1 && page <= 100000, 'Invalid report page');
    const size = 250;
    const limit: {orderBy?: {id:'asc'},skip?:number,take?:number} = pageText ? { orderBy: { id: 'asc' as const }, skip: (page - 1) * size, take: size } : {};
    const current = async () =>
      String(
        (
          await this.db.audit.findFirst({
            where: { tenant: tenantId },
            orderBy: { id: 'desc' },
            select: { id: true },
          })
        )?.id || 0,
      );
    const version = pageText ? await current() : '';
    if (page > 1) check(version === revision, 'Records changed. Refresh this report.');
    const createdAt = {
      gte: new Date(from + 'T00:00:00+05:00'),
      lt: new Date(+new Date(to + 'T00:00:00+05:00') + 86400000),
    };
    const where = { tenantId, createdAt };
    const [orders, returns, purchases, reversals, book, losses] = await Promise.all([
      this.db.order.findMany({
        ...limit,
        where: { ...where, status: { not: 'cancelled' } },
        include: { items: true },
      }),
      this.db.salesReturn.findMany({ ...limit, where }),
      this.db.purchase.findMany({
        ...limit,
        where: { tenantId, date: { gte: dbDate(from), lte: dbDate(to) } },
      }),
      this.db.supplierPayment.findMany({
        ...limit,
        where: { tenantId, kind: 'return', date: { gte: dbDate(from), lte: dbDate(to) } },
      }),
      page === 1 ? this.books.statements(tenantId, from, to) : null,
      this.db.stockLoss.findMany({
        ...limit,
        where: { tenantId, date: { gte: dbDate(from), lte: dbDate(to) } },
      }),
    ]);
    const adjustments = await this.db.operation.findMany({
      ...limit,
      where: { tenantId, stamp: createdAt, kind: { in: ['Expired', 'Adjustment'] } },
    });
    const refs = await this.db.order.findMany({
      where: { tenantId, id: { in: returns.map((r) => r.orderId) } },
      select: { id: true, salesman: true },
    });
    const linked = await this.db.purchase.findMany({
      where: { tenantId, id: { in: reversals.map((r) => r.purchaseId || '') } },
    });
    const representatives = new Map(refs.map((o) => [o.id, o.salesman]));
    const originalBills = new Map(linked.map((b) => [b.id, b]));
    if (pageText) check(version === (await current()), 'Records changed. Refresh this report.');
    return plain({
      ...(pageText
        ? {
            revision: version,
            more: [orders, returns, purchases, reversals, losses, adjustments].some(
              (rows) => rows.length === size,
            ),
          }
        : {}),
      adjustments: adjustments.filter((x) => x.kind === 'Expired' || x.qty < 0),
      orders,
      returns: returns.map((r) => ({ ...r, salesman: representatives.get(r.orderId) })),
      purchases,
      reversals: reversals.map((r) => ({
        ...r,
        item: (originalBills.get(r.purchaseId || '')?.items as any[])?.[r.line ?? 0],
      })),
      book,
      losses,
    });
  }
  @Get()
  async read(@CurrentUser() u: AuthUser,@Query() q:Record<string,string>={}) {
    this.access(u);
    const panel=q.panel
    if(panel)options(q)
    const compact=panel && q.compact==='1'
    const need=(...views:string[])=>!panel||views.includes(panel)
    const kinds:Record<string,string[]>={bank:['Close'],buy:['PO','Receive','Warehouse'],supply:['Employee','Profile','Issue','Collect','Accounted','Return','Damage','Shortage','Deposit','Settle'],stock:['Warehouse'],inventory:['Warehouse']}
    const tenantId = u.tenantId,
      where = { tenantId };
    return this.db.$transaction(
      async (tx) => {
        const returned = !panel||q.form==="Issue"?await tx.salesReturn.findMany({
          where,
          select: { orderId: true },
          distinct: ['orderId'],
        }):[];
        const previouslyReturned = new Set(returned.map((r) => r.orderId));
        const events = await tx.operation.findMany({ where: {...where,...(panel?{kind:{in:kinds[panel]||[]}}:{})}, orderBy: [{ stamp: 'asc' },{id:'asc'}] });
        const policies = need('credit')?await tx.creditPolicy.findMany({ where }):[];
        const orders = need('supply')?await tx.order.findMany({
          where: { tenantId, status: { not: 'cancelled' },...(panel&&q.form!=='Issue'?{id:{in:events.filter(e=>e.kind==='Issue').map(e=>e.ref)}}:{}) },
          select: { id: true, code: true, total: true, shop: true, shopId: true, createdAt: true },
          orderBy: { seq: 'desc' },
        }):[];
        const shops = need('credit')?await tx.shop.findMany({ where, orderBy:[{createdAt:'asc'},{id:'asc'}], select: { id: true, name: true, phone: true } }):[];
        const products = need('codes')||(!compact&&need('inventory','stock'))||q.form==='PO'?await tx.product.findMany({ where, orderBy: { name: 'asc' } }):[];
        const sold = !panel?await tx.$queryRaw<
          { id: string; last: Date }[]
        >`SELECT i."productId" id,max(o."createdAt") AS last FROM "OrderItem" i JOIN "Order" o ON o.id=i."orderId" WHERE o."tenantId"=${tenantId} AND o.status<>'cancelled' GROUP BY 1` : [];
        const debts = need('credit')?await tx.udharEntry.groupBy({ by: ['shopId'], where, _sum: { udharAmt: true } }):[];
        const assignments = new Set(events.filter((e) => e.kind === 'Issue').map((e) => e.ref));
        const due = new Map<string, number>(),
          overdue = new Map<string, number>();
        const selected = new Set([
          ...policies.map((c) => c.shopId),
          ...orders.filter((o) => assignments.has(o.id)).map((o) => o.shopId),
        ]);
        const accounts = await statementsForShops(
          tx,
          tenantId,
          [...selected].filter((id): id is string => !!id),true,
        );
        const aging: {
          shopId: string;
          invoice: string;
          issued: string;
          deadline: string;
          late: number;
          due: number;
        }[] = [];
        const terms = new Map(policies.map((c) => [c.shopId, c]));
        for (const shopId of selected) {
          if (!shopId) continue;
          const policy = terms.get(shopId);
          const { bills } = accounts(shopId);
          for (const bill of bills) {
            due.set(bill.key, bill.due / 100);
            if (policy && bill.due > 0) {
              const deadline = +dbDate(bill.date) + policy.days * 86400000;
              aging.push({
                shopId,
                invoice: bill.code,
                issued: bill.date,
                deadline: new Date(deadline).toISOString().slice(0, 10),
                late: Math.max(0, (+dbDate(isoDate()) - deadline) / 86400000),
                due: bill.due / 100,
              });
            }
            if (policy && bill.due > 0 && +dbDate(bill.date) + policy.days * 86400000 < +dbDate(isoDate()))
              overdue.set(shopId, (overdue.get(shopId) || 0) + bill.due);
          }
        }
        const last = new Map(sold.map((p) => [p.id, p.last]));
        const debt = new Map(debts.map((d) => [d.shopId, Number(d._sum.udharAmt)]));
        const result=plain({
          today: isoDate(),
          aging: aging.sort((a, b) => b.late - a.late),
          events,
          products: products.map((p) => ({ ...p, last: last.get(p.id) })),
          orders: orders
            .filter((o) => o.shopId && (!previouslyReturned.has(o.id) || assignments.has(o.id)))
            .map((o) => ({ ...o, due: due.get('sync_' + o.code) ?? 0 })),
          shops: shops.map((s) => ({
            ...s,
            balance: debt.get(s.id) || 0,
            overdue: (overdue.get(s.id) || 0) / 100,
            policy: terms.get(s.id),
          })),
          suppliers: !panel||q.form==='PO'?await tx.supplier.findMany({ where, select: { id: true, name: true } }):[],
          lots: !compact&&need("inventory")?await tx.lot.findMany({ where: { tenantId, qty: { gt: 0 } } }):[],
          codes: need('codes')?await tx.barcode.findMany({ where,orderBy:{code:'asc'} }):[],
          cash: need('bank','supply')?await cash(tx, tenantId):null,
        });
        if(compact && panel==='inventory') return {...operational(result,q),metrics:await metrics(tx,tenantId,q.warehouse||'',result.today)};
        return panel?operational(result,q):result;
      },
      { isolationLevel: 'RepeatableRead', timeout: 30000 },
    );
  }
  @Post()
  async write(@CurrentUser() u: AuthUser, @Body() b: any) {
    this.access(u);
    check(
      b && typeof b === 'object' && typeof b.id === 'string' && isUUID(b.id),
      'Invalid posting identifier',
    );
    const { tenantId, id: actor } = u;
    const { id, kind } = b;
    const base = { tenantId, id, actor, kind };
    await this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${tenantId}))`;
        check(!(await tx.operation.count({ where: { tenantId, id } })), 'Already posted. Refresh the page.');
        if (
          [
            'Employee',
            'Profile',
            'Issue',
            'Collect',
            'Deposit',
            'Settle',
            'Accounted',
            'Damage',
            'Return',
            'Shortage',
          ].includes(kind)
        ) {
          await supply(
            tx,
            u,
            b,
            new FundsController(this.db, this.rt),
            new SalesReturnsService(this.db, this.rt),
          );
          return;
        }
        if (['Expired', 'Barcode', 'Batch', 'Stock transfer', 'PO', 'Receive', 'Adjustment'].includes(kind)) {
          await inventory(tx, this.db, tenantId, actor, b);
          return;
        }
        if (kind === 'Credit') {
          const shopId = word(b.shopId),
            ceiling = amount(b.ceiling, true),
            days = qty(b.days);
          check(days <= 3650, 'Check allowed days');
          await tx.shop.findFirstOrThrow({ where: { tenantId, id: shopId } });
          await tx.creditPolicy.upsert({
            where: { tenantId_shopId: { tenantId, shopId } },
            create: { tenantId, shopId, ceiling, days },
            update: { ceiling, days },
          });
          await tx.operation.create({
            data: { ...base, subject: shopId, ref: shopId, amount: ceiling, qty: days },
          });
          return;
        }
        if (kind === 'Warehouse' || kind === 'Bank') {
          const ref = word(b.name);
          check(
            !['main', 'cash in hand', 'main warehouse'].includes(ref.toLowerCase()),
            'Reserved account name',
          );
          await tx.operation.create({ data: { ...base, ref, subject: id } });
          return;
        }
        check(
          kind === 'Transfer' || kind === 'Close' || kind === 'Capital' || kind === 'Allocate',
          'Unknown action',
        );
        const book = await cash(tx, tenantId),
          reason = word(b.reason);
        const account = (key: string) => book.accounts.find((a) => a.id === key && !a.id.startsWith('held:'));
        const target = account(b.target);
        check(target, 'Select an account');
        if (kind === 'Allocate') {
          const entry = book.rows.find((r) => r.kind === b.entry && r.ref === b.reference);
          check(
            entry && account(entry.account) && !['Deposit', 'Transfer', 'Journal'].includes(entry.kind),
            'Choose an original receipt or payment.',
          );
          check(
            entry.account === b.source && entry.account !== target.id,
            'The entry has changed or is already in this account.',
          );
          const reducing = entry.value > 0 ? account(entry.account)! : target;
          check(
            cents(reducing.balance) >= Math.abs(cents(entry.value)),
            'Insufficient funds in the affected account.',
          );
          await tx.operation.create({
            data: {
              ...base,
              amount: Math.abs(entry.value),
              subject: target.id,
              ref: entry.kind + '|' + entry.ref,
              detail: { reason, from: entry.account },
            },
          });
          return;
        }
        const value = amount(b.amount, kind === 'Close');
        if (kind === 'Capital') {
          await tx.journal.create({
            data: {
              id,
              tenantId,
              actor,
              date: dbDate(isoDate()),
              amount: value,
              dr: 'cash',
              cr: 'equity',
              memo: reason,
            },
          });
          if (target.id !== 'cash')
            await tx.operation.create({
              data: {
                ...base,
                kind: 'Transfer',
                amount: value,
                subject: 'cash',
                ref: target.id,
                detail: { reason },
              },
            });
          else
            await tx.operation.create({
              data: { ...base, amount: value, subject: 'cash', ref: 'cash', detail: { reason } },
            });
        } else if (kind === 'Transfer') {
          const source = account(b.source);
          check(
            source && source.id !== target.id && cents(source.balance) >= cents(value),
            'Check accounts and available balance',
          );
          await tx.operation.create({
            data: { ...base, amount: value, subject: source.id, ref: target.id, detail: { reason } },
          });
        } else {
          check(
            !(await tx.operation.findFirst({
              where: { tenantId, kind: 'Close', ref: isoDate() + ' · ' + target.id },
            })),
            'Already closed for this account today.',
          );
          const expected = target.balance;
          await tx.operation.create({
            data: {
              ...base,
              subject: target.id,
              ref: isoDate() + ' · ' + target.id,
              amount: value,
              detail: { expected, difference: (cents(value) - cents(expected)) / 100, reason },
            },
          });
        }
      },
      { timeout: 20000 },
    );
    await this.rt.changed(tenantId, 'Product', 'Order', 'Udhar', 'Sync', 'Shop');
    return { id };
  }
}
