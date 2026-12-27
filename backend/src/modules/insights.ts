// Dashboard stats and reports, computed from orders and cached in Redis.
import { Controller, Get, Module, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../auth/auth.service';
import { CurrentUser, Page } from '../auth/guard';
import { CacheService, PrismaService, isoDate, prettyDate } from '../common/core';

const COLORS = ['#16a34a', '#6366f1', '#f59e0b', '#ef4444', '#0891b2'];
const fmt = (n: number) => Math.round(n).toLocaleString('en-IN');

interface Sale {
  code: string; shop: string; customer: string; salesman: string; status: string; payment: string;
  total: number; profit: number; createdAt: Date; lines: { name: string; qty: number; price: number }[];
}

@ApiTags('Dashboard & Reports') @ApiBearerAuth()
@Controller()
class InsightsController {
  constructor(private readonly prisma: PrismaService, private readonly cache: CacheService) {}

  private async sales(tenantId: string, from: Date, to = new Date(9999, 11, 31)): Promise<Sale[]> {
    const rows = await this.prisma.order.findMany({
      where: { tenantId, createdAt: { gte: from, lte: to } },
      include: { items: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((o) => {
      const lines = o.items.map((i) => ({
        name: i.name, qty: i.qty, price: i.price.toNumber(), cost: i.cost.toNumber(),
      }));
      return {
        code: o.code, shop: o.shop, customer: o.customer, salesman: o.salesman, status: o.status,
        payment: o.payment, total: o.total.toNumber(), createdAt: o.createdAt, lines,
        // Items with unknown cost (free text) contribute no profit rather than a guess.
        profit: lines.reduce((s, l) => s + (l.cost > 0 ? (l.price - l.cost) * l.qty : 0), 0),
      };
    });
  }

  @Page('dashboard') @Get('dashboard/stats')
  dashboard(@CurrentUser() u: AuthUser) {
    return this.cache.remember(u.tenantId, `dash:${isoDate()}`, () => this.buildDashboard(u.tenantId));
  }

  private async buildDashboard(tenantId: string) {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const week = new Date(today);
    week.setDate(today.getDate() - today.getDay());
    const month = new Date(today.getFullYear(), today.getMonth(), 1);
    const earliest = week < month ? week : month;

    const [orders, products, shops, losses] = await Promise.all([
      this.sales(tenantId, earliest),
      this.prisma.product.findMany({ where: { tenantId } }),
      this.prisma.shop.findMany({ where: { tenantId, createdAt: { gte: earliest } } }),
      this.prisma.stockLoss.findMany({ where: { tenantId } }),
    ]);
    const low = products.filter((p) => p.stock <= p.threshold).sort((a, b) => a.stock - b.stock);

    const period = (from: Date) => {
      const live = orders.filter((o) => o.createdAt >= from && o.status !== 'cancelled');
      // Loss ids are the millisecond timestamp the UI assigned.
      const lost = losses.filter((l) => Number(l.id) >= from.getTime());
      return {
        sales: fmt(live.reduce((s, o) => s + o.total, 0)),
        profit: fmt(live.reduce((s, o) => s + o.profit, 0)),
        loss: fmt(lost.reduce((s, l) => s + l.lossValue.toNumber(), 0)),
        orders: fmt(live.length),
        delivery: fmt(live.filter((o) => o.status === 'completed').length),
        newC: fmt(shops.filter((s) => s.createdAt >= from).length),
        stock: fmt(low.length),
      };
    };

    const revenue = new Map<string, number>();
    orders.filter((o) => o.createdAt >= month && o.status !== 'cancelled')
      .forEach((o) => o.lines.forEach((l) => revenue.set(l.name, (revenue.get(l.name) ?? 0) + l.qty * l.price)));
    const top = [...revenue].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const recent = await this.prisma.order.findMany({
      where: { tenantId }, include: { items: true }, orderBy: { createdAt: 'desc' }, take: 5,
    });
    const badge: Record<string, string> = { completed: 'ok', cancelled: 'low' };

    return {
      periodData: { daily: period(today), weekly: period(week), monthly: period(month) },
      lowStockAlerts: low.slice(0, 6).map((p) => ({
        name: p.name, cat: p.cat, stock: p.stock,
        status: p.stock === 0 ? 'low' : 'mid', label: p.stock === 0 ? 'Out of Stock' : 'Low Stock',
      })),
      topSellingProducts: top.map(([name, value], i) => ({
        name, revenue: `Rs ${fmt(value)}`, pct: Math.round((value / (top[0][1] || 1)) * 100), color: COLORS[i],
      })),
      recentOrders: recent.map((o) => ({
        id: o.code, customer: o.shop || o.customer || 'Walk-in',
        items: o.items.reduce((s, i) => s + i.qty, 0), amount: `Rs ${fmt(o.total.toNumber())}`,
        status: badge[o.status] ?? 'mid', statusLabel: o.status[0].toUpperCase() + o.status.slice(1),
        date: prettyDate(o.createdAt),
      })),
    };
  }

  @Page('reports') @Get('reports/summary')
  @ApiQuery({ name: 'from', required: false }) @ApiQuery({ name: 'to', required: false })
  summary(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
    const start = new Date(`${valid(from) ?? '2020-01-01'}T00:00:00`);
    const end = new Date(`${valid(to) ?? isoDate()}T23:59:59.999`);
    return this.cache.remember(u.tenantId, `rep:${+start}:${+end}`, () => this.buildReport(u.tenantId, start, end));
  }

  private async buildReport(tenantId: string, start: Date, end: Date) {
    const span = end.getTime() - start.getTime();
    const year = end.getFullYear();
    const [all, previous, yearly, shops, activeSalesmen] = await Promise.all([
      this.sales(tenantId, start, end),
      this.sales(tenantId, new Date(start.getTime() - span - 1), new Date(start.getTime() - 1)),
      this.sales(tenantId, new Date(year, 0, 1), new Date(year, 11, 31, 23, 59, 59, 999)),
      this.prisma.shop.findMany({ where: { tenantId } }),
      this.prisma.user.count({ where: { tenantId, role: 'salesman', status: { in: ['Active', 'active'] } } }),
    ]);
    const live = (list: Sale[]) => list.filter((o) => o.status !== 'cancelled');
    const sum = (list: Sale[], f: (o: Sale) => number) => Math.round(list.reduce((s, o) => s + f(o), 0));
    const trend = (now: number, before: number) =>
      before ? Math.round(((now - before) / Math.abs(before)) * 100) : null;
    const cur = live(all);
    const prev = live(previous);

    const byMonth = (f: (o: Sale) => number) =>
      Array.from({ length: 12 }, (_, m) => sum(live(yearly).filter((o) => o.createdAt.getMonth() === m), f));

    const group = (key: (o: Sale) => string) => {
      const map = new Map<string, { orders: number; revenue: number }>();
      cur.forEach((o) => {
        const name = key(o);
        if (!name) return;
        const g = map.get(name) ?? { orders: 0, revenue: 0 };
        map.set(name, { orders: g.orders + 1, revenue: g.revenue + o.total });
      });
      return [...map].map(([name, g]) => ({ name, ...g })).sort((a, b) => b.revenue - a.revenue);
    };

    const cityOf = new Map(shops.map((s) => [s.name.toLowerCase(), s.city]));
    const cities = group((o) => cityOf.get(o.shop.toLowerCase()) || '').slice(0, 6);
    const cityTotal = cities.reduce((s, c) => s + c.revenue, 0) || 1;
    const topShops = group((o) => o.shop).slice(0, 30);
    const maxOrders = Math.max(1, ...topShops.map((s) => s.orders));

    return {
      stats: {
        totalRevenue: sum(cur, (o) => o.total),
        totalOrders: cur.length,
        totalProfit: sum(cur, (o) => o.profit),
        activeShops: shops.filter((s) => s.status === 'active').length,
        activeSalesmen,
        revenueTrend: trend(sum(cur, (o) => o.total), sum(prev, (o) => o.total)),
        ordersTrend: trend(cur.length, prev.length),
        profitTrend: trend(sum(cur, (o) => o.profit), sum(prev, (o) => o.profit)),
      },
      monthlyRevenue: byMonth((o) => o.total),
      monthlyProfit: byMonth((o) => o.profit),
      monthlyOrders: byMonth(() => 1),
      cityBreakdown: cities.map((c) => ({ city: c.name, pct: Math.round((c.revenue / cityTotal) * 100) })),
      topSalesmen: group((o) => o.salesman),
      topShops: topShops.map((s) => ({
        ...s, city: cityOf.get(s.name.toLowerCase()) || '', pct: Math.round((s.orders / maxOrders) * 100),
      })),
      recentOrders: all.slice(-30).reverse().map((o) => ({
        id: o.code, shop: o.shop || o.customer || 'Walk-in', amount: o.total,
        status: o.status === 'cancelled' ? 'cancelled' : o.payment === 'Paid' ? 'paid' : 'pending',
      })),
    };
  }
}

@Module({ controllers: [InsightsController] })
export class InsightsModule {}
