import { AccountingService } from '../accounting/accounting.service';
import { Prisma } from '@prisma/client';
import { BadRequestException, Injectable } from '@nestjs/common';
import { AuthUser } from '../../auth/auth.service';
import { PrismaService } from '../../common/prisma.service';
import { CacheService } from '../../common/cache.service';
import { dbDate, dayText, isoDate, prettyDate } from '../../common/date';

const COLORS = ['#16a34a', '#6366f1', '#f59e0b', '#ef4444', '#0891b2'];

const fmt = (n: number) => Math.round(n).toLocaleString('en-IN');

type Totals = { orders: number; sales: number; profit: number; delivered: number };
const TZ = () => process.env.TZ || 'Asia/Karachi';

@Injectable()
export class InsightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
    private readonly accounting: AccountingService,
  ) {}

  /** createdAt is stored in UTC; grouping must follow the shop's calendar. */
  private local(column = Prisma.sql`o."createdAt"`) {
    return Prisma.sql`((${column} AT TIME ZONE 'UTC') AT TIME ZONE ${TZ()})`;
  }

  /** Order totals for a range, summed by PostgreSQL. Cancelled orders are excluded. */
  private async totals(tenantId: string, from: Date, to: Date): Promise<Totals> {
    const [row] = await this.prisma.$queryRaw<Totals[]>`
      SELECT COUNT(*)::int AS orders, COALESCE(SUM(total), 0)::float8 AS sales,
        COUNT(*) FILTER (WHERE status = 'completed')::int AS delivered, COALESCE(SUM(profit), 0)::float8 AS profit
      FROM "Order"
      WHERE "tenantId" = ${tenantId} AND "createdAt" >= ${from} AND "createdAt" < ${to} AND status <> 'cancelled'`;
    const [back] = await this.prisma.$queryRaw<{ total: number; profit: number }[]>`
      SELECT COALESCE(SUM(total), 0)::float8 AS total, COALESCE(SUM(profit), 0)::float8 AS profit
      FROM "SalesReturn" WHERE "tenantId" = ${tenantId} AND "createdAt" >= ${from} AND "createdAt" < ${to}`;
    return { ...row, sales: row.sales - back.total, profit: row.profit - back.profit };
  }

  private async topProducts(tenantId: string, from: Date) {
    return this.prisma.$queryRaw<{ name: string; value: number }[]>`
      SELECT i.name, SUM(i.qty * i.price)::float8 AS value
      FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
      WHERE o."tenantId" = ${tenantId} AND o."createdAt" >= ${from} AND o.status <> 'cancelled'
      GROUP BY i.name ORDER BY value DESC LIMIT 5`;
  }

  async performance(u: AuthUser, period = 'weekly', from?: string, to?: string) {
    const tenant = u.tenantId;
    const now = new Date(),
      today = isoDate(now);
    const start = new Date(now);
    if (period === 'weekly') start.setDate(now.getDate() - now.getDay());
    else if (period === 'monthly') start.setDate(1);
    else if (!['daily', 'all', 'custom'].includes(period)) throw new BadRequestException('Invalid period');
    const first =
      period === 'all' ? '0001-01-01' : period === 'custom' ? dayText(dbDate(from || '')) : isoDate(start);
    const last = period === 'custom' ? dayText(dbDate(to || from || '')) : today;
    if (first > last) throw new BadRequestException('Start date must be on or before end date');
    const tz = TZ();
    const rows = await this.prisma.$queryRaw<any[]>`
      WITH events(d,s,p,e,l,n,c) AS (
      SELECT (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::date,total,profit,0,0,1,0 FROM "Order" WHERE "tenantId"=${tenant} AND status<>'cancelled'
      UNION ALL SELECT (("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz})::date,-total,-profit,0,0,0,0 FROM "SalesReturn" WHERE "tenantId"=${tenant}
      UNION ALL SELECT date,0,0,amount,0,0,0 FROM "Expense" WHERE "tenantId"=${tenant}
      UNION ALL SELECT date,0,0,0,"lossValue",0,0 FROM "StockLoss" WHERE "tenantId"=${tenant}
      UNION ALL SELECT date,0,0,0,0,0,amount FROM "CustomerFund" WHERE "tenantId"=${tenant} AND kind='payment'
      UNION ALL SELECT date,0,0,0,0,0,-"udharAmt" FROM "UdharEntry" WHERE "tenantId"=${tenant} AND type='payment' AND left(id,4)<>'ret_' AND left(id,5)<>'fund_'
      )
      SELECT d::text AS date,sum(s)::float8 sales,sum(p)::float8 gross,sum(e)::float8 expense,coalesce(sum(l),0)::float8 loss,sum(n)::int orders,sum(c)::float8 collected
      FROM events WHERE d BETWEEN ${first}::date AND ${last}::date GROUP BY d ORDER BY d`;
    const fromDate = period === 'all' ? rows[0]?.date || last : first;
    const length = 1 + (+dbDate(last) - +dbDate(fromDate)) / 86400000;
    const unit = length > 1096 ? 'year' : length > 62 ? 'month' : 'day';
    const buckets = new Map<string, { label: string; sales: number; expense: number; profit: number }>();
    const key = (date: string) => date.slice(0, unit === 'year' ? 4 : unit === 'month' ? 7 : 10);
    for (const d = dbDate(fromDate); dayText(d) <= last;) {
      const label = key(dayText(d));
      buckets.set(label, { label, sales: 0, expense: 0, profit: 0 });
      if (unit === 'year') d.setUTCFullYear(d.getUTCFullYear() + 1, 0, 1);
      else if (unit === 'month') d.setUTCMonth(d.getUTCMonth() + 1, 1);
      else d.setUTCDate(d.getUTCDate() + 1);
      if (d.getUTCFullYear() > 9999) break;
    }
    const totals = { sales: 0, gross: 0, expense: 0, loss: 0, orders: 0, collected: 0 };
    const round = (n: number) => Math.round(n * 100) / 100;
    for (const r of rows) {
      const b = buckets.get(key(r.date))!;
      b.sales = round(b.sales + r.sales);
      b.expense = round(b.expense + r.expense);
      b.profit = round(b.profit + r.gross - r.expense - r.loss);
      for (const k of Object.keys(totals) as (keyof typeof totals)[]) totals[k] = round(totals[k] + r[k]);
    }
    return { from: fromDate, to: last, unit, totals, points: [...buckets.values()] };
  }

  dashboard(u: AuthUser) {
    return this.cache.remember(u.tenantId, `dash15:${isoDate()}`, () => this.buildDashboard(u.tenantId));
  }

  private async buildDashboard(tenantId: string) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const day = (offset: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
    const week = day(-today.getDay());
    const month = new Date(today.getFullYear(), today.getMonth(), 1);
    const lastMonth = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const end = day(1);

    const [low, lowCount, top, recent, todayTotals, books] = await Promise.all([
      this.prisma.$queryRaw<{ name: string; cat: string; stock: number }[]>`
        SELECT name, cat, stock FROM "Product" WHERE "tenantId" = ${tenantId} AND stock <= threshold ORDER BY stock LIMIT 6`,
      this.prisma.$queryRaw<{ n: number }[]>`
        SELECT COUNT(*)::int AS n FROM "Product" WHERE "tenantId" = ${tenantId} AND stock <= threshold`,
      this.topProducts(tenantId, month),
      this.prisma.order.findMany({
        where: { tenantId },
        include: { items: true },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      this.totals(tenantId, today, end),
      this.accounting.statements(tenantId),
    ]);

    const change = (now: number, before: number) =>
      before ? Math.round(((now - before) / Math.abs(before)) * 100) : null;
    const newShops = (from: Date, to: Date) =>
      this.prisma.shop.count({ where: { tenantId, createdAt: { gte: from, lt: to } } });
    const [stats] = await this.prisma.$queryRaw<any[]>`
      SELECT
       (SELECT COALESCE(SUM(stock*purchase),0)::float8 FROM "Product" WHERE "tenantId"=${tenantId}) AS "currentCostEstimate",
       (SELECT COALESCE(SUM(GREATEST(d,0)),0)::float8 FROM
         (SELECT SUM("udharAmt") d FROM "UdharEntry" WHERE "tenantId"=${tenantId} GROUP BY "shopId") q) AS outstanding,
       (SELECT COALESCE(SUM(GREATEST(d,0)),0)::float8 FROM
         (SELECT SUM(v) d FROM (
          SELECT id,"openingBalance" v FROM "Supplier" WHERE "tenantId"=${tenantId}
          UNION ALL SELECT "supplierId","totalAmount"-"paidAmount"-"advanceUsed" FROM "Purchase" WHERE "tenantId"=${tenantId}
          UNION ALL SELECT "supplierId", CASE kind WHEN 'advance' THEN 0 WHEN 'opening' THEN amount ELSE credit-amount END FROM "SupplierPayment" WHERE "tenantId"=${tenantId}
         ) amounts GROUP BY id) q) AS payable`;
    const period = async (from: Date, previousFrom: Date) => {
      // Loss ids are the millisecond timestamp the UI assigned.
      const [cur, prev, newC, prevNewC, [lost]] = await Promise.all([
        this.totals(tenantId, from, end),
        this.totals(tenantId, previousFrom, from),
        newShops(from, end),
        newShops(previousFrom, from),
        this.prisma.$queryRaw<{ value: number }[]>`
          SELECT COALESCE(SUM("lossValue"), 0)::float8 AS value FROM "StockLoss"
          WHERE "tenantId" = ${tenantId} AND date>=${isoDate(from)}::date AND date<${isoDate(end)}::date`,
      ]);
      const [cash] = await this.prisma.$queryRaw<any[]>`
      SELECT (COALESCE((SELECT -SUM("udharAmt") FROM "UdharEntry" WHERE "tenantId"=${tenantId}
       AND type='payment' AND left(id,4)<>'ret_' AND left(id,5)<>'fund_' AND date>=${isoDate(from)}::date AND date<${isoDate(end)}::date),0)
       +COALESCE((SELECT SUM(amount) FROM "CustomerFund" WHERE "tenantId"=${tenantId} AND kind='payment'
       AND date>=${isoDate(from)}::date AND date<${isoDate(end)}::date),0))::float8 AS collected`;
      return {
        ...stats,
        valuation: books.balanceSheet.inventory,
        valuationDate: books.to,
        ...cash,
        grossAmount: cur.profit,
        lossAmount: lost.value,
        sales: fmt(cur.sales),
        profit: fmt(cur.profit),
        loss: fmt(lost.value),
        orders: fmt(cur.orders),
        delivery: fmt(cur.delivered),
        newC: fmt(newC),
        stock: fmt(lowCount[0].n),
        trend: {
          sales: change(cur.sales, prev.sales),
          profit: change(cur.profit, prev.profit),
          newC: change(newC, prevNewC),
        },
        ordersToday: todayTotals.orders,
        deliveryRate: cur.orders ? Math.round((cur.delivered / cur.orders) * 100) : null,
      };
    };
    const [daily, weekly, monthly] = await Promise.all([
      period(today, day(-1)),
      period(week, day(-today.getDay() - 7)),
      period(month, lastMonth),
    ]);
    const badge: Record<string, string> = { completed: 'ok', cancelled: 'low' };

    return {
      periodData: { daily, weekly, monthly },
      lowStockAlerts: low.map((p) => ({
        name: p.name,
        cat: p.cat,
        stock: p.stock,
        status: p.stock === 0 ? 'low' : 'mid',
        label: p.stock === 0 ? 'Out of Stock' : 'Low Stock',
      })),
      topSellingProducts: top.map((p, i) => ({
        name: p.name,
        revenue: `Rs ${fmt(p.value)}`,
        pct: Math.round((p.value / (top[0].value || 1)) * 100),
        color: COLORS[i],
      })),
      recentOrders: recent.map((o) => ({
        id: o.code,
        customer: o.shop || o.customer || 'Walk-in',
        items: o.items.reduce((s, i) => s + i.qty, 0),
        amount: `Rs ${fmt(o.total.toNumber())}`,
        status: badge[o.status] ?? 'mid',
        statusLabel: o.status[0].toUpperCase() + o.status.slice(1),
        date: prettyDate(o.createdAt),
      })),
    };
  }

  summary(u: AuthUser, from?: string, to?: string,query:Record<string,string>={}) {
    const pages=['staffPage','shopsPage','ordersPage'].map(k=>Number(query[k]||1))
    if(pages.some(p=>!Number.isInteger(p)||p<1||p>1000000))throw new BadRequestException('Invalid page')
    const paged=query.ordersPage!==undefined||query.shopsPage!==undefined||query.staffPage!==undefined
    const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
    const start = new Date(`${valid(from) ?? '2020-01-01'}T00:00:00`);
    const end = new Date(`${valid(to) ?? isoDate()}T23:59:59.999`);
    return this.cache.remember(u.tenantId, `rep20:${+start}:${+end}:${paged?pages.join("-"):"all"}`, () =>
      this.buildReport(u.tenantId, start, end,paged?pages:undefined),
    );
  }

  private async buildReport(tenantId: string, start: Date, end: Date,pages?:number[]) {
    const span = end.getTime() - start.getTime();
    const year = end.getFullYear();
    const inRange = Prisma.sql`o."tenantId" = ${tenantId} AND o."createdAt" >= ${start} AND o."createdAt" <= ${end}`;
    const live = Prisma.sql`${inRange} AND o.status <> 'cancelled'`;
    type Group = { name: string; orders: number; revenue: number };

    const [
      cur,
      prev,
      monthly,
      monthlyProfit,
      salesmen,
      topShops,
      cities,
      recent,
      activeShops,
      activeSalesmen,
    ] = await Promise.all([
      this.totals(tenantId, start, new Date(end.getTime() + 1)),
      this.totals(tenantId, new Date(start.getTime() - span - 1), start),
      this.prisma.$queryRaw<{ m: number; revenue: number; orders: number }[]>`
          SELECT EXTRACT(MONTH FROM ${this.local()})::int AS m, SUM(o.total)::float8 AS revenue, COUNT(*)::int AS orders
          FROM "Order" o WHERE o."tenantId" = ${tenantId} AND o.status <> 'cancelled'
            AND o."createdAt" >= ${new Date(year, 0, 1)} AND o."createdAt" < ${new Date(year + 1, 0, 1)}
          GROUP BY 1`,
      this.prisma.$queryRaw<{ m: number; profit: number }[]>`
          SELECT EXTRACT(MONTH FROM ${this.local()})::int AS m, SUM(o.profit)::float8 AS profit
          FROM "Order" o
          WHERE o."tenantId" = ${tenantId} AND o.status <> 'cancelled'
            AND o."createdAt" >= ${new Date(year, 0, 1)} AND o."createdAt" < ${new Date(year + 1, 0, 1)}
          GROUP BY 1`,
      this.prisma.$queryRaw<Group[]>`
          SELECT o.salesman AS name, COUNT(*)::int AS orders, SUM(o.total)::float8 AS revenue
          FROM "Order" o WHERE ${live} AND o.salesman <> '' GROUP BY 1 ORDER BY revenue DESC  ,name LIMIT ${pages?10:100} OFFSET ${pages?(pages[0]-1)*10:0}`,
      this.prisma.$queryRaw<(Group & { city: string })[]>`
          SELECT g.name, g.orders, g.revenue,
            COALESCE((SELECT s.city FROM "Shop" s WHERE s."tenantId" = ${tenantId} AND s.name = g.name LIMIT 1), '') AS city
          FROM (SELECT o.shop AS name, COUNT(*)::int AS orders, SUM(o.total)::float8 AS revenue
                FROM "Order" o WHERE ${live} AND o.shop <> '' GROUP BY 1 ORDER BY revenue DESC,name LIMIT ${pages?10:30} OFFSET ${pages?(pages[1]-1)*10:0}) g
          ORDER BY g.revenue DESC,g.name`,
      this.prisma.$queryRaw<{ city: string; revenue: number }[]>`
          SELECT s.city, SUM(o.total)::float8 AS revenue
          FROM "Order" o JOIN "Shop" s ON s.id = o."shopId"
          WHERE ${live} AND s.city <> '' GROUP BY 1 ORDER BY revenue DESC LIMIT 6`,
      this.prisma.order.findMany({
        where: { tenantId, createdAt: { gte: start, lte: end } },
        orderBy: [{createdAt:'desc'},{id:'desc'}],
        skip:pages?(pages[2]-1)*10:0,take:pages?10:30,
      }),
      this.prisma.shop.count({ where: { tenantId, status: 'active' } }),
      this.prisma.user.count({ where: { tenantId, role: 'salesman', status: { in: ['Active', 'active'] } } }),
    ]);

    const returns = await this.prisma.$queryRaw<{ m: number; total: number; profit: number }[]>`
      SELECT EXTRACT(MONTH FROM ${this.local(Prisma.sql`"createdAt"`)})::int AS m,
        SUM(total)::float8 AS total, SUM(profit)::float8 AS profit
      FROM "SalesReturn" WHERE "tenantId" = ${tenantId}
        AND "createdAt" >= ${new Date(year, 0, 1)} AND "createdAt" < ${new Date(year + 1, 0, 1)}
      GROUP BY 1`;
    const returnedIn = (month: number) => returns.find((r) => r.m === month);

    const trend = (now: number, before: number) =>
      before ? Math.round(((now - before) / Math.abs(before)) * 100) : null;
    const months = <T extends { m: number }>(rows: T[], value: (row: T) => number) =>
      Array.from({ length: 12 }, (_, i) => {
        const row = rows.find((r) => r.m === i + 1);
        return row ? Math.round(value(row)) : 0;
      });
    const cityTotal = cities.reduce((s, c) => s + c.revenue, 0) || 1;
    const [counts]=await this.prisma.$queryRaw<{orders:number,shops:number,staff:number}[]>`
      SELECT count(*)::int orders,count(distinct nullif(o.shop,'')) filter(where o.status<>'cancelled')::int shops,
      count(distinct nullif(o.salesman,'')) filter(where o.status<>'cancelled')::int staff FROM "Order" o WHERE ${inRange}`
    const {profitLoss}=await this.accounting.statements(tenantId,isoDate(start),isoDate(end))
    const maxOrders = Math.max(1,...topShops.map(s=>s.orders));

    return {
      counts,expenses:profitLoss.expenses,net:profitLoss.net,losses:profitLoss.losses,
      stats: {
        totalRevenue: Math.round(cur.sales),
        totalOrders: cur.orders,
        totalProfit: Math.round(cur.profit),
        activeShops,
        activeSalesmen,
        revenueTrend: trend(cur.sales, prev.sales),
        ordersTrend: trend(cur.orders, prev.orders),
        profitTrend: trend(cur.profit, prev.profit),
      },
      monthlyRevenue: months(monthly, (r) => r.revenue - (returnedIn(r.m)?.total ?? 0)),
      monthlyProfit: months(monthlyProfit, (r) => r.profit - (returnedIn(r.m)?.profit ?? 0)),
      monthlyOrders: months(monthly, (r) => r.orders),
      cityBreakdown: cities.map((c) => ({ city: c.city, pct: Math.round((c.revenue / cityTotal) * 100) })),
      topSalesmen: salesmen,
      topShops: topShops.map((s) => ({ ...s, pct: Math.round((s.orders / maxOrders) * 100) })),
      recentOrders: recent.map((o) => ({
        id: o.code,
        shop: o.shop || o.customer || 'Walk-in',
        amount: o.total.toNumber(),
        status: o.status === 'cancelled' ? 'cancelled' : o.payment === 'Paid' ? 'paid' : 'pending',
      })),
    };
  }
}
