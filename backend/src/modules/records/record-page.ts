import { PrismaService } from '../../common/prisma.service';
import { windowOf } from '../../common/window';
import { dbDate, isoDate } from '../../common/date';
import { plain } from '../../common/serialize';
import { BadRequestException } from '@nestjs/common';

function record({ tenantId, id, ...rest }: any) {
  return plain({
    id: /^\d+$/.test(id) && String(Number(id)) === id && Number.isSafeInteger(+id) ? +id : id,
    ...rest,
  });
}
export async function recordPage(
  db: PrismaService,
  tenantId: string,
  model: string,
  q: Record<string, string>,
) {
  if (
    !['expense', 'supplier', 'stockLoss', 'stockReturn'].includes(model) ||
    Object.values(q).some((v) => typeof v !== 'string' || v.length > 250)
  )
    throw new BadRequestException('Invalid list parameters');
  const scope = { tenantId },
    where: any = { tenantId },
    limit = windowOf(q.page, model === 'supplier' ? 12 : 15);
  const table = (db as any)[model];
  const today = dbDate(isoDate()),
    year = today.getUTCFullYear(),
    month = today.getUTCMonth();
  const start = (m: number) => new Date(Date.UTC(year, m, 1));
  const thisMonth = { gte: start(month), lt: start(month + 1) };
  const stats: Record<string, any> = {};
  if (q.search) {
    const fields =
      model === 'supplier'
        ? ['name', 'contactPerson', 'phone']
        : model === 'expense'
          ? ['title', 'notes']
          : ['productName'];
    where.OR = fields.map((k) => ({ [k]: { contains: q.search, mode: 'insensitive' } }));
  }
  if (model === 'supplier') {
    if (q.status && q.status !== 'all') where.status = q.status;
    const rows = await db.supplier.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      ...limit,
    });
    const summaries = await db.$queryRaw<any[]>`
  WITH buys AS (SELECT "supplierId" id,sum("totalAmount") purchased,sum("paidAmount"+"advanceUsed") paid,count(*) purchases FROM "Purchase" WHERE "tenantId"=${tenantId} GROUP BY 1),
  movement AS (SELECT "supplierId" id,sum(case kind when 'advance' then 0 when 'opening' then -amount else amount-coalesce(credit,0) end) paid,sum(case when kind='return' then amount else 0 end) returned FROM "SupplierPayment" WHERE "tenantId"=${tenantId} GROUP BY 1)
  SELECT s.id,s.status,coalesce(b.purchases,0)::int purchases,m.id is not null linked,
  (coalesce(b.purchased,0)-coalesce(m.returned,0))::float8 value,
  greatest(0,s."openingBalance"+coalesce(b.purchased,0)-coalesce(b.paid,0)-coalesce(m.paid,0))::float8 payable
  FROM "Supplier" s LEFT JOIN buys b ON b.id=s.id LEFT JOIN movement m ON m.id=s.id WHERE s."tenantId"=${tenantId}`;
    const selected = q.id ? await db.supplier.findFirst({ where: { tenantId, id: q.id } }) : null;
    const visible = new Set(rows.map((r) => r.id));
    stats.summary = Object.fromEntries(summaries.filter((x) => visible.has(x.id)).map((x) => [x.id, x]));
    stats.count = summaries.length;
    stats.active = summaries.filter((x) => x.status === 'Active').length;
    stats.payable = summaries.reduce((s, r) => s + Math.round(r.payable * 100), 0) / 100;
    stats.value = summaries.reduce((s, r) => s + Math.round(r.value * 100), 0) / 100;
    return {
      items: rows.map(record),
      selected: selected ? record(selected) : null,
      total: await db.supplier.count({ where }),
      stats,
    };
  }
  if (model === 'expense') {
    if (q.cat && q.cat !== 'all') where.category = q.cat;
    const dates: Record<string, any> = {
      today,
      week: { gte: new Date(+today - today.getUTCDay() * 86400000) },
      month: thisMonth,
      year: { gte: start(0), lt: start(12) },
    };
    if (Object.hasOwn(dates, q.range)) where.date = dates[q.range];
    const sum = async (w: any) =>
      Number((await db.expense.aggregate({ where: w, _sum: { amount: true } }))._sum.amount || 0);
    [stats.all, stats.today, stats.month, stats.filtered] = await Promise.all([
      sum(scope),
      sum({ ...scope, date: today }),
      sum({ ...scope, date: thisMonth }),
      sum(where),
    ]);
  } else {
    const totals = await table.aggregate({
      where: scope,
      _sum: { qty: true, ...(model === 'stockLoss' ? { lossValue: true } : {}) },
    });
    stats.qty = totals._sum.qty || 0;
    if (model === 'stockLoss') {
      stats.value = Number(totals._sum.lossValue || 0);
      stats.month = Number(
        (await db.stockLoss.aggregate({ where: { ...scope, date: thisMonth }, _sum: { lossValue: true } }))
          ._sum.lossValue || 0,
      );
    }
  }
  stats.count = await table.count({ where: scope });
  const rows = await table.findMany({ where, orderBy: [{ date: 'desc' }, { id: 'desc' }], ...limit });
  return { items: rows.map(record), total: await table.count({ where }), stats };
}
