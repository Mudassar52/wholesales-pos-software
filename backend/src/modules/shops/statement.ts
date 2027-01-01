import { Prisma } from '@prisma/client';
import { isoDate, dayText } from '../../common/date';
import { toPaisa as cents } from '../../common/money';

type Tx = Prisma.TransactionClient;
type Split = { key: string; code: string; value: number };
export type Bill = {
  key: string;
  code: string;
  date: string;
  stamp: number;
  amount: number;
  due: number;
  spot: number;
  products: any[];
  customer: string;
  salesman: string;
};
type Row = {
  date: string;
  stamp: number;
  label: string;
  billed: number;
  received: number;
  billKey?: string;
  allocations?: Split[];
  source?: string;
};
export function funds(rows: { kind: string; amount: Prisma.Decimal }[]) {
  return rows.reduce(
    (n, r) =>
      n + (r.kind === 'payment' ? 0 : ['refund', 'use'].includes(r.kind) ? -1 : 1) * cents(Number(r.amount)),
    0,
  );
}
export function allocate(bills: Bill[], value: number, key?: string) {
  const parts: Split[] = [];
  for (const b of bills) {
    if (!value) break;
    if (b.due <= 0 || (key && key !== b.key)) continue;
    const n = Math.min(value, b.due);
    b.due -= n;
    value -= n;
    parts.push({ key: b.key, code: b.code, value: n });
  }
  return parts;
}
export async function settlement(tx: Tx, tenantId: string, shopId: string) {
  return (await statementsForShops(tx, tenantId, [shopId], true))(shopId);
}
export async function statement(tx: Tx, tenantId: string, shopId: string) {
  return (await statementsForShops(tx, tenantId, [shopId]))(shopId);
}
// One set of queries for all customers in a recovery or settlement report.
export async function statementsForShops(tx: Tx, tenantId: string, shopIds: string[], balancesOnly = false) {
  const where = { tenantId, shopId: { in: shopIds } };
  function indexed<T extends { shopId: string | null }>(rows: T[]) {
    const groups = new Map<string, T[]>();
    for (const row of rows) {
      if (!row.shopId) continue;
      const list = groups.get(row.shopId) || [];
      list.push(row);
      groups.set(row.shopId, list);
    }
    return (id: string) => groups.get(id) || [];
  }
  if (balancesOnly) {
    const orders = indexed(
      await tx.order.findMany({
        where: { ...where, status: { not: 'cancelled' } },
        select: { shopId: true, total: true, payment: true, advance: true, createdAt: true, code: true },
      }),
    );
    const entries = indexed(await tx.udharEntry.findMany({ where }));
    const moves = indexed(await tx.customerFund.findMany({ where }));
    const returns = indexed(
      await tx.salesReturn.findMany({
        where,
        select: {
          shopId: true,
          id: true,
          code: true,
          orderCode: true,
          createdAt: true,
          cashRefund: true,
          total: true,
        },
      }),
    );
    return (id: string) => assemble(orders(id), entries(id), moves(id), returns(id), true);
  }
  const orders = indexed(
    await tx.order.findMany({ where: { ...where, status: { not: 'cancelled' } }, include: { items: true } }),
  );
  const entries = indexed(await tx.udharEntry.findMany({ where }));
  const funds = indexed(await tx.customerFund.findMany({ where, orderBy: { createdAt: 'asc' } }));
  const returns = indexed(await tx.salesReturn.findMany({ where }));
  return (id: string) => assemble(orders(id), entries(id), funds(id), returns(id));
}
// Reuse the exact same allocation replay as a full statement without loading
// order lines, building display labels or constructing the three ledgers.
export async function invoiceOptions(tx: Tx, tenantId: string, shopId: string) {
  const where = { tenantId, shopId };
  const orders = await tx.order.findMany({
    where: { ...where, status: { not: 'cancelled' } },
    select: { total: true, payment: true, advance: true, createdAt: true, code: true },
  });
  const entries = await tx.udharEntry.findMany({
    where: { ...where, NOT: [{ id: { startsWith: 'sync_' } }, { id: { startsWith: 'fund_' } }] },
  });
  const funds = await tx.customerFund.findMany({
    where: { ...where, kind: { in: ['payment', 'use'] } },
    select: {
      id: true,
      allocations: true,
      amount: true,
      kind: true,
      createdAt: true,
      date: true,
      memo: true,
    },
  });
  return { bills: assemble(orders, entries, funds, [], true).bills };
}
type OrderLine = Prisma.OrderGetPayload<{ include: { items: true } }>;
type Amounts = Pick<OrderLine, 'total' | 'payment' | 'advance' | 'createdAt' | 'code'> &
  Partial<Pick<OrderLine, 'customer' | 'salesman' | 'items'>>;
function assemble(
  orders: Amounts[],
  entries: Prisma.UdharEntryGetPayload<{}>[],
  movements: Pick<
    Prisma.CustomerFundGetPayload<{}>,
    'id' | 'allocations' | 'amount' | 'kind' | 'createdAt' | 'date' | 'memo'
  >[],
  returns: Pick<
    Prisma.SalesReturnGetPayload<{}>,
    'id' | 'code' | 'orderCode' | 'createdAt' | 'cashRefund' | 'total'
  >[],
  balancesOnly = false,
) {
  const sales: Row[] = [],
    payments: Row[] = [],
    advances: Row[] = [],
    bills: Bill[] = [];
  const time = (d: Date, date = isoDate(d)) => ({ stamp: d.getTime(), date });
  const sort = (a: { date: string; stamp: number }, b: typeof a) =>
    a.date.localeCompare(b.date) || a.stamp - b.stamp;
  for (const o of orders) {
    const amount = cents(Number(o.total)),
      spot = o.payment === 'Udaar' ? cents(Number(o.advance)) : amount;
    bills.push({
      ...time(o.createdAt),
      key: 'sync_' + o.code,
      code: o.code,
      amount,
      spot,
      due: amount - spot,
      customer: o.customer ?? '',
      salesman: o.salesman ?? '',
      products: (o.items ?? []).map((i) => ({
        name: i.name,
        qty: i.qty,
        price: Number(i.price),
        ctn: i.ctn,
      })),
    });
  }
  for (const e of entries) {
    if (e.type !== 'udhar' || e.id.startsWith('sync_')) continue;
    const products = Array.isArray(e.products) ? (e.products as any[]) : [];
    const spot = cents(Number(e.advance)),
      due = cents(Number(e.udharAmt));
    const code =
      products[0]?.ctn === 'OLD_UDHAR' || !products.length ? 'OLD' : 'UDH-' + e.id.slice(-6).toUpperCase();
    bills.push({
      ...time(e.createdAt, dayText(e.date)),
      key: e.id,
      code,
      amount: due + spot,
      spot,
      due,
      customer: '',
      salesman: '',
      products,
    });
  }
  bills.sort(sort);
  if (bills.filter((b) => b.code === 'OLD').length > 1)
    for (const b of bills) if (b.code === 'OLD') b.code = 'OLD-' + b.key.slice(-6).toUpperCase();
  if (!balancesOnly)
    for (const b of bills) {
      const t = { date: b.date, stamp: b.stamp };
      sales.push({
        ...t,
        label: b.code.startsWith('OLD')
          ? 'Old Balance · ' + b.code + ' — ' + (b.products[0]?.name || 'Previous balance carried forward')
          : 'Invoice · ' + b.code + ' — ' + b.products.map((i) => i.name + ' ×' + i.qty).join(', '),
        billKey: b.key,
        billed: b.amount,
        received: 0,
      });
      if (b.spot) {
        const r = {
          ...t,
          label: 'Payment — Paid on the spot',
          billed: 0,
          received: b.spot,
          allocations: [{ key: b.key, code: b.code, value: b.spot }],
        };
        payments.push(r);
        sales.push({ ...r, label: 'Payment · ' + b.code + ' — Paid on the spot' });
      }
    }
  // In balance mode accumulate in paisa before applying allocations. A cash
  // receipt can contain unallocated money, so summing final bill dues is unsafe.
  let outstanding = balancesOnly ? bills.reduce((sum, b) => sum + b.due, 0) : 0;
  const refs = new Map(bills.map((b) => [b.key, b]));
  function receipt(
    t: { date: string; stamp: number },
    amount: number,
    parts: Split[],
    source = 'cash',
    memo = '',
  ) {
    const title = source === 'use' ? 'Advance Used' : 'Payment Received';
    const dest =
      parts.length > 1
        ? ' — spread across ' + parts.length + ' invoices'
        : parts.length
          ? ' · ' + parts[0].code
          : ' — Unallocated';
    const row = {
      ...t,
      label:
        title +
        dest +
        (source === 'use'
          ? ' — Rs ' + (amount / 100).toLocaleString('en-US') + ' adjusted from advance balance'
          : '') +
        (memo ? ' — ' + memo : ''),
      billed: 0,
      received: amount,
      allocations: parts,
      source,
    };
    sales.push(row);
    payments.push(row);
    return row.label;
  }
  for (const m of movements) {
    const t = time(m.createdAt, dayText(m.date)),
      amount = cents(Number(m.amount));
    if (balancesOnly && m.kind !== 'use' && m.kind !== 'payment') continue;
    let label =
      (
        {
          deposit: 'Advance Received · ADV',
          credit: 'Return Credit · RET',
          refund: 'Advance Refunded · REF',
        } as Record<string, string>
      )[m.kind] + (m.memo ? ' — ' + m.memo : '');
    if (m.kind === 'use' || m.kind === 'payment') {
      const parts = m.allocations as unknown as Split[];
      for (const part of parts) {
        const b = refs.get(part.key);
        if (b) b.due -= part.value;
      }
      if (balancesOnly) {
        outstanding -= amount;
        continue;
      }
      if (!balancesOnly) label = receipt(t, amount, parts, m.kind, m.memo);
    }
    if (m.kind !== 'payment') {
      const incoming = m.kind === 'deposit' || m.kind === 'credit';
      advances.push({ ...t, label, billed: incoming ? amount : 0, received: incoming ? 0 : amount });
    }
  }
  // Preserve explicitly linked legacy receipts before allocating unlinked sums oldest first.
  const legacy = entries
    .filter((e) => e.type === 'payment' && !e.id.startsWith('fund_'))
    .sort(
      (a, b) =>
        Number(!!b.relatedEntryId) - Number(!!a.relatedEntryId) ||
        +a.date - +b.date ||
        +a.createdAt - +b.createdAt,
    );
  const retMap = new Map(returns.map((r) => ['ret_' + r.code, r]));
  // Outstanding balances only decrease during replay. Never rescan paid bills.
  let cursor = 0;
  function fifo(value: number) {
    const parts: Split[] = [];
    while (value > 0 && cursor < bills.length) {
      const bill = bills[cursor];
      if (bill.due <= 0) {
        cursor++;
        continue;
      }
      const n = Math.min(value, bill.due);
      bill.due -= n;
      value -= n;
      parts.push({ key: bill.key, code: bill.code, value: n });
    }
    return parts;
  }
  for (const e of legacy) {
    const value = -cents(Number(e.udharAmt));
    const linked = e.relatedEntryId ? refs.get(e.relatedEntryId) : undefined;
    const parts = e.relatedEntryId ? (linked ? allocate([linked], value) : []) : fifo(value);
    const left = value - parts.reduce((n, x) => n + x.value, 0);
    if (left > 0 && e.relatedEntryId) parts.push(...fifo(left));
    const t = time(e.createdAt, dayText(e.date)),
      ret = retMap.get(e.id);
    if (!ret) {
      if (balancesOnly) outstanding -= value;
      else receipt(t, value, parts);
    }
  }
  const held = new Map(
    movements.filter((m) => m.kind === 'credit').map((m) => [m.id, cents(Number(m.amount))]),
  );
  for (const r of returns) {
    const cash = cents(Number(r.cashRefund)),
      credit = held.get('return:' + r.id) || 0;
    if (balancesOnly) {
      outstanding += cash + credit - cents(Number(r.total));
      continue;
    }
    sales.push({
      ...time(r.createdAt),
      label:
        'Sales return · ' +
        r.code +
        ' — ' +
        r.orderCode +
        (cash ? ' · Cash refund Rs ' + cash / 100 : '') +
        (credit ? ' · Advance credit Rs ' + credit / 100 : ''),
      billKey: 'sync_' + r.orderCode,
      billed: -cents(Number(r.total)),
      received: -cash - credit,
    });
  }
  const result = (rows: Row[]) => {
    let balance = 0,
      billed = 0,
      received = 0;
    const list = rows
      .sort(sort)
      .map((r) => {
        billed += r.billed;
        received += r.received;
        balance = billed - received;
        return { ...r, balance };
      })
      .reverse();
    return { list, billed, received, balance };
  };
  if (balancesOnly)
    return {
      bills,
      sales: { ...result([]), balance: outstanding },
      payments: result([]),
      advances: { ...result([]), balance: funds(movements) },
    };
  return { bills, sales: result(sales), payments: result(payments), advances: result(advances) };
}
