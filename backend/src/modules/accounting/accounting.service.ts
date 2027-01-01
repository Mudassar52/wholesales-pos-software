import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CacheService } from '../../common/cache.service';
import { isoDate } from '../../common/date';
import { fromPaisa, toPaisa } from '../../common/money';
import { PrismaService } from '../../common/prisma.service';

export const ACCOUNTS = {
  cash: { name: 'Cash / Bank', type: 'asset' },
  receivable: { name: 'Accounts receivable', type: 'asset' },
  inventory: { name: 'Inventory', type: 'asset' },
  supplierAdvances:{name:'Supplier advances',type:'asset'},
  advances: {name:'Customer advances',type:'liability'},
  payable: { name: 'Accounts payable', type: 'liability' },
  equity: { name: 'Opening balance', type: 'equity' },
  sales: { name: 'Sales', type: 'income' },
  cogs: { name: 'Cost of goods sold', type: 'expense' },
  expenses: { name: 'Expenses', type: 'expense' },
  losses: { name: 'Stock losses', type: 'expense' },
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

  private journal(tenantId: string, from: string, to: string) {
    const tz = process.env.TZ || 'Asia/Karachi';
    return Prisma.sql`
      WITH o AS (
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day,
          SUM(total) AS total, SUM(CASE WHEN payment = 'Udaar' THEN advance ELSE total END) AS paid, SUM(cost) AS cost
        FROM "Order" WHERE "tenantId" = ${tenantId} AND status <> 'cancelled' GROUP BY 1
      ),
      u AS (
        SELECT date::text AS day, type, "udharAmt" AS amt, advance,
          -- A carried-over old balance is opening capital, not a sale made now.
          CASE WHEN jsonb_typeof(products) = 'array' AND jsonb_array_length(products) > 0
            AND products->0->>'ctn' IS DISTINCT FROM 'OLD_UDHAR' THEN 'sales' ELSE 'equity' END AS source
        FROM "UdharEntry" WHERE "tenantId" = ${tenantId} AND left(id,5) <> 'sync_' AND left(id,4) <> 'ret_' AND left(id,5) <> 'fund_'
      ),
      r AS (
        SELECT to_char(("createdAt" AT TIME ZONE 'UTC') AT TIME ZONE ${tz}, 'YYYY-MM-DD') AS day,
          "cashRefund" AS cash, total - "cashRefund" AS credit, cost
        FROM "SalesReturn" WHERE "tenantId" = ${tenantId}
      ),
      p AS (SELECT date::text AS day, sum("totalAmount") AS total, sum("paidAmount") AS paid, sum("advanceUsed") used FROM "Purchase" WHERE "tenantId" = ${tenantId} GROUP BY 1),
      t(day, dr, cr, amount) AS (
        SELECT day, 'cash', 'sales', paid FROM o
        UNION ALL SELECT day, 'receivable', 'sales', total - paid FROM o
        UNION ALL SELECT day, 'cogs', 'inventory', cost FROM o
        UNION ALL SELECT day, 'receivable', source, amt FROM u WHERE type = 'udhar'
        UNION ALL SELECT day, 'cash', source, advance FROM u WHERE type = 'udhar'
        UNION ALL SELECT day, 'cash', 'receivable', -amt FROM u WHERE type = 'payment'
        UNION ALL SELECT date::text,
          CASE kind WHEN 'deposit' THEN 'cash' WHEN 'payment' THEN 'cash' WHEN 'credit' THEN 'receivable' ELSE 'advances' END,
          CASE kind WHEN 'refund' THEN 'cash' WHEN 'use' THEN 'receivable' WHEN 'payment' THEN 'receivable' ELSE 'advances' END,amount
          FROM "CustomerFund" WHERE "tenantId"=${tenantId}
        -- customer returns reverse the sale and bring the goods back
        UNION ALL SELECT day, 'sales', 'cash', cash FROM r
        UNION ALL SELECT day, 'sales', 'receivable', credit FROM r
        UNION ALL SELECT day, 'inventory', 'cogs', cost FROM r
        UNION ALL SELECT day, 'inventory', 'cash', paid FROM p
        UNION ALL SELECT day, 'inventory', 'payable', total - paid FROM p
        UNION ALL SELECT '0000-00-00', 'equity', 'payable', "openingBalance" FROM "Supplier" WHERE "tenantId" = ${tenantId}
        UNION ALL SELECT day,'payable','supplierAdvances',used FROM p
        UNION ALL SELECT date::text, CASE kind WHEN 'advance' THEN 'supplierAdvances' WHEN 'opening' THEN 'equity' ELSE 'payable' END,
         CASE kind WHEN 'opening' THEN 'payable' WHEN 'return' THEN 'inventory' ELSE 'cash' END,amount-credit FROM "SupplierPayment" WHERE "tenantId"=${tenantId}
        UNION ALL SELECT date::text,'supplierAdvances','inventory',credit FROM "SupplierPayment" WHERE "tenantId"=${tenantId} AND kind='return'
        UNION ALL SELECT date::text, 'expenses', 'cash', amount FROM "Expense" WHERE "tenantId" = ${tenantId}
        UNION ALL SELECT date::text,'inventory','cogs',qty*"unitCost" FROM "StockReturn" WHERE "tenantId"=${tenantId} AND "unitCost" IS NOT NULL
        UNION ALL SELECT date::text,dr,cr,amount FROM "Journal" WHERE "tenantId"=${tenantId}
        UNION ALL SELECT date::text,
          'losses', 'inventory', "lossValue" FROM "StockLoss" WHERE "tenantId" = ${tenantId}
      ),
      -- Aggregate each posting pair once before expanding debit and credit sides.
      grouped AS (
        SELECT dr, cr, SUM(amount) lifetime,
          SUM(amount) FILTER (WHERE day >= ${from}) period,
          SUM(amount) FILTER (WHERE day <= (
            SELECT max(date)::text FROM "Closing" WHERE "tenantId"=${tenantId} AND date<=${to}::date
          )) closed
        FROM t WHERE day BETWEEN '0000-00-00' AND ${to} GROUP BY dr,cr
      ),
      lines(account,debit,credit,pd,pc,cd,cc) AS (
        SELECT dr,lifetime,0,period,0,closed,0 FROM grouped
        UNION ALL SELECT cr,0,lifetime,0,period,0,closed FROM grouped
      )`;
  }

  statements(tenantId: string, from?: string, to?: string) {
    const valid = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
    const end = valid(to) ?? isoDate();
    const start = valid(from) ?? `${end.slice(0, 8)}01`;
    return this.cache.remember(tenantId, `acc:${start}:${end}`, () => this.build(tenantId, start, end));
  }

  private async build(tenantId: string, from: string, to: string) {
    // The empty grouping also returns opening balances for a new business.
    type Totals = Row & {pd:number;pc:number;cd:number;cc:number;settings:Record<string,unknown>};
    const rows = await this.prisma.$queryRaw<Totals[]>`
      ${this.journal(tenantId,from,to)}
      SELECT account, coalesce(sum(debit),0)::float8 debit, coalesce(sum(credit),0)::float8 credit,
        coalesce(sum(pd),0)::float8 pd, coalesce(sum(pc),0)::float8 pc,
        coalesce(sum(cd),0)::float8 cd, coalesce(sum(cc),0)::float8 cc,
        (SELECT jsonb_build_object('openingCash',data->>'openingCash','openingStock',data->>'openingStock')
          FROM "BusinessSettings" WHERE "tenantId"=${tenantId}) settings
      FROM lines GROUP BY GROUPING SETS ((account),())`;
    const data = rows[0]?.settings ?? {};
    const asOf = rows.filter(r=>r.account);
    const period = asOf.map(r=>({account:r.account,debit:r.pd,credit:r.pc}));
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

    {
      const closed = net(asOf.map(r=>({account:r.account,debit:r.cd,credit:r.cc})));
      for(const a of ['sales','cogs','expenses','losses'] as Account[]){
        const v=closed.get(a)??0;add(a,-v);add('equity',v);
      }
    }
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
        supplierAdvances:fromPaisa(amount(balances,'supplierAdvances')),
        assets: fromPaisa(amount(balances,'supplierAdvances')+amount(balances, 'cash') + amount(balances, 'receivable') + amount(balances, 'inventory')),
        advances: fromPaisa(-amount(balances, 'advances')),
        payable: fromPaisa(-amount(balances, 'payable')),
        opening: fromPaisa(-amount(balances, 'equity')),
        profit: fromPaisa(retained),
        liabilitiesAndEquity: fromPaisa(-amount(balances,'advances') -amount(balances, 'payable') - amount(balances, 'equity') + retained),
      },
    };
  }
}
