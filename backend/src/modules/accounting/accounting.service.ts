import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CacheService } from '../../common/cache.service';
import { isoDate } from '../../common/date';
import { fromPaisa, toPaisa } from '../../common/money';
import { PrismaService } from '../../common/prisma.service';

export const ACCOUNTS = {
  cash: { name: 'Cash / Bank', type: 'asset' },
  receivable: { name: 'Udhar (customers se lena)', type: 'asset' },
  inventory: { name: 'Stock (maal)', type: 'asset' },
  payable: { name: 'Suppliers ko dena', type: 'liability' },
  equity: { name: 'Opening balance (sarmaya)', type: 'equity' },
  sales: { name: 'Sales', type: 'income' },
  cogs: { name: 'Beche hue maal ki laagat', type: 'expense' },
  expenses: { name: 'Kharche', type: 'expense' },
  losses: { name: 'Maal ka nuqsan', type: 'expense' },
} as const;

type Account = keyof typeof ACCOUNTS;
interface Row { account: Account; debit: number; credit: number }

/**
 * Double-entry books derived from the shop's records: every event below posts an equal
 * debit and credit, so the books can never drift from the data and always balance.
 */
@Injectable()
export class AccountingService {
  constructor(private readonly prisma: PrismaService, private readonly cache: CacheService) {}

  private journal(tenantId: string) {
    const tz = process.env.TZ || 'Asia/Karachi';
    return Prisma.sql`
      WITH o AS (
        SELECT id, total, CASE WHEN payment = 'Udaar' THEN advance ELSE total END AS paid,
          to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day
        FROM "Order" WHERE "tenantId" = ${tenantId} AND status <> 'cancelled'
      ),
      cost AS (
        SELECT o.day, SUM(i.cost * i.qty) AS amount FROM o JOIN "OrderItem" i ON i."orderId" = o.id GROUP BY o.day
      ),
      u AS (
        SELECT date AS day, type, "udharAmt" AS amt, advance,
          -- A carried-over old balance is opening capital, not a sale made now.
          CASE WHEN jsonb_typeof(products) = 'array' AND jsonb_array_length(products) > 0
            AND products->0->>'ctn' IS DISTINCT FROM 'OLD_UDHAR' THEN 'sales' ELSE 'equity' END AS source
        FROM "UdharEntry" WHERE "tenantId" = ${tenantId} AND id NOT LIKE 'sync\_%'
      ),
      p AS (SELECT date AS day, "totalAmount" AS total, "paidAmount" AS paid FROM "Purchase" WHERE "tenantId" = ${tenantId}),
      t(day, dr, cr, amount) AS (
        SELECT day, 'cash', 'sales', paid FROM o
        UNION ALL SELECT day, 'receivable', 'sales', total - paid FROM o
        UNION ALL SELECT day, 'cogs', 'inventory', amount FROM cost
        UNION ALL SELECT day, 'receivable', source, amt FROM u WHERE type = 'udhar'
        UNION ALL SELECT day, 'cash', source, advance FROM u WHERE type = 'udhar'
        UNION ALL SELECT day, 'cash', 'receivable', -amt FROM u WHERE type = 'payment'
        UNION ALL SELECT day, 'inventory', 'cash', paid FROM p
        UNION ALL SELECT day, 'inventory', 'payable', total - paid FROM p
        UNION ALL SELECT '0000-00-00', 'equity', 'payable', "openingBalance" FROM "Supplier" WHERE "tenantId" = ${tenantId}
        UNION ALL SELECT date, 'payable', 'cash', amount FROM "SupplierPayment" WHERE "tenantId" = ${tenantId}
        UNION ALL SELECT date, 'expenses', 'cash', amount FROM "Expense" WHERE "tenantId" = ${tenantId}
        UNION ALL SELECT
          CASE WHEN id ~ '^[0-9]{12,14}$'
            THEN to_char(to_timestamp(id::numeric / 1000) AT TIME ZONE ${tz}, 'YYYY-MM-DD') ELSE date END,
          'losses', 'inventory', "lossValue" FROM "StockLoss" WHERE "tenantId" = ${tenantId}
      ),
      lines AS (
        SELECT day, dr AS account, amount AS debit, 0 AS credit FROM t
        UNION ALL SELECT day, cr, 0, amount FROM t
      )`;
  }

  private sum(tenantId: string, from: string, to: string) {
    return this.prisma.$queryRaw<Row[]>`
      ${this.journal(tenantId)}
      SELECT account, SUM(debit)::float8 AS debit, SUM(credit)::float8 AS credit
      FROM lines WHERE day >= ${from} AND day <= ${to} GROUP BY account`;
  }

  statements(tenantId: string, from?: string, to?: string) {
    const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
    const end = valid(to) ?? isoDate();
    const start = valid(from) ?? `${end.slice(0, 8)}01`;
    return this.cache.remember(tenantId, `acc:${start}:${end}`, () => this.build(tenantId, start, end));
  }

  private async build(tenantId: string, from: string, to: string) {
    const [asOf, period, settings] = await Promise.all([
      this.sum(tenantId, '0000-00-00', to),
      this.sum(tenantId, from, to),
      this.prisma.businessSettings.findUnique({ where: { tenantId } }),
    ]);
    const data = (settings?.data ?? {}) as Record<string, unknown>;
    const openingCash = Number(data.openingCash) || 0;
    const openingStock = Number(data.openingStock) || 0;

    // Net balance per account, debit positive, worked in paisa.
    const net = (rows: Row[]) => {
      const map = new Map<Account, number>();
      rows.forEach((r) => map.set(r.account, toPaisa(r.debit) - toPaisa(r.credit)));
      return map;
    };
    const balances = net(asOf);
    const add = (a: Account, paisa: number) => balances.set(a, (balances.get(a) ?? 0) + paisa);
    add('cash', toPaisa(openingCash));
    add('inventory', toPaisa(openingStock));
    add('equity', -toPaisa(openingCash) - toPaisa(openingStock));

    const trialBalance = (Object.keys(ACCOUNTS) as Account[]).map((key) => {
      const value = balances.get(key) ?? 0;
      return { key, ...ACCOUNTS[key], debit: fromPaisa(Math.max(value, 0)), credit: fromPaisa(Math.max(-value, 0)) };
    });
    const moved = net(period);
    const amount = (map: Map<Account, number>, a: Account) => map.get(a) ?? 0;
    const sales = -amount(moved, 'sales');
    const cogs = amount(moved, 'cogs');
    const expenses = amount(moved, 'expenses');
    const losses = amount(moved, 'losses');
    const retained = -amount(balances, 'sales') - amount(balances, 'cogs') - amount(balances, 'expenses') - amount(balances, 'losses');

    return {
      from, to, openingCash, openingStock,
      trialBalance,
      totals: {
        debit: fromPaisa(trialBalance.reduce((s, r) => s + toPaisa(r.debit), 0)),
        credit: fromPaisa(trialBalance.reduce((s, r) => s + toPaisa(r.credit), 0)),
      },
      profitLoss: {
        sales: fromPaisa(sales), cogs: fromPaisa(cogs), gross: fromPaisa(sales - cogs),
        expenses: fromPaisa(expenses), losses: fromPaisa(losses),
        net: fromPaisa(sales - cogs - expenses - losses),
      },
      balanceSheet: {
        cash: fromPaisa(amount(balances, 'cash')),
        receivable: fromPaisa(amount(balances, 'receivable')),
        inventory: fromPaisa(amount(balances, 'inventory')),
        assets: fromPaisa(amount(balances, 'cash') + amount(balances, 'receivable') + amount(balances, 'inventory')),
        payable: fromPaisa(-amount(balances, 'payable')),
        opening: fromPaisa(-amount(balances, 'equity')),
        profit: fromPaisa(retained),
        liabilitiesAndEquity: fromPaisa(-amount(balances, 'payable') - amount(balances, 'equity') + retained),
      },
    };
  }
}
