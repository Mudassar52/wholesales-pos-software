import { Prisma } from '@prisma/client';
import { BadRequestException } from '@nestjs/common';
import { windowOf } from '../../common/window';
import { PrismaService } from '../../common/prisma.service';

export async function orderPage(
  db: PrismaService,
  tenant: string,
  q: Record<string, string>,
  employee?: string,
) {
  const invoices = q.view === 'invoices';
  if (
    !(
      employee ? ['personal', 'recent', 'credit', 'detail'] : ['invoices', 'active', 'returns', 'profile']
    ).includes(q.view) ||
    Object.values(q).some((x) => typeof x !== 'string' || x.length > 200)
  )
    throw new BadRequestException('Invalid filters');
  const { skip, take } = windowOf(
    q.page,
    q.view === 'active' ? 15 : q.view === 'returns' ? 8 : ['profile', 'recent'].includes(q.view) ? 10 : 12,
  );
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  if (q.range === 'week') since.setDate(since.getDate() - 7);
  if (q.range === 'month') since.setMonth(since.getMonth() - 1);
  if (q.range === 'year') since.setFullYear(since.getFullYear() - 1);
  const term = (q.search || '').toLowerCase();
  const sort =
    q.sort === 'amount-h'
      ? Prisma.sql`total desc,`
      : q.sort === 'amount-l'
        ? Prisma.sql`total asc,`
        : Prisma.empty;
  const direction = q.sort === 'oldest' ? Prisma.sql`asc` : Prisma.sql`desc`;
  if (q.days && !['0', '7', '30', '90', '365'].includes(q.days))
    throw new BadRequestException('Invalid day range');
  const history = !['active', 'invoices'].includes(q.view)
    ? Prisma.empty
    : q.globalSearch
      ? Prisma.sql`AND strpos(lower(concat_ws(' ',o.code,o.shop,o.customer,o.phone)),${q.globalSearch.toLowerCase()})>0`
      : Number(q.days) > 0
        ? Prisma.sql`AND o."createdAt">=${new Date(Date.now() - Number(q.days) * 86400000)}`
        : Prisma.empty;
  const scope = employee ? Prisma.sql`o."salesmanId"=${employee}` : Prisma.sql`true`;
  const mode = invoices
    ? Prisma.sql`o.status='completed'`
    : q.view === 'active'
      ? Prisma.sql`o.status not in ('completed','cancelled')`
      : q.view === 'profile'
        ? Prisma.sql`o.status<>'cancelled' and o."salesmanId"=${q.employee || ''}`
        : q.view === 'returns'
          ? Prisma.sql`o.status<>'cancelled' and ${q.shopId ? Prisma.sql`o."shopId"=${q.shopId}` : term ? Prisma.sql`true` : Prisma.sql`false`}`
          : ['personal', 'recent'].includes(q.view)
            ? q.payment && q.payment !== 'all'
              ? Prisma.sql`o.status<>'cancelled'`
              : Prisma.sql`true`
            : Prisma.sql`o.payment='Udaar' AND o.status<>'cancelled' ${q.view === 'detail' ? Prisma.sql`AND o.shop=${q.shop || ''}` : Prisma.empty}`;
  const base = Prisma.sql`
 WITH returns AS (
 SELECT r."orderId" id,sum(r.total-r."cashRefund"-coalesce(f.amount,0)) credit FROM "SalesReturn" r LEFT JOIN "CustomerFund" f ON f."tenantId"=r."tenantId" AND f.id='return:'||r.id AND f.kind='credit' WHERE r."tenantId"=${tenant} GROUP BY 1
 ), paid AS (
 SELECT "relatedEntryId" code,-sum("udharAmt") amount FROM "UdharEntry" WHERE "tenantId"=${tenant} AND type='payment' AND left(id,4)<>'ret_' GROUP BY 1
 ), base AS (
 SELECT o.*,coalesce(p.amount,0) settled,greatest(0,o.total-o.advance-coalesce(r.credit,0)-coalesce(p.amount,0)) remaining, (o.status<>'cancelled' AND o.payment='Udaar' AND o.total-o.advance-coalesce(r.credit,0)-coalesce(p.amount,0)>0) due
 FROM "Order" o LEFT JOIN returns r ON r.id=o.id LEFT JOIN paid p ON p.code='sync_'||o.code
 WHERE o."tenantId"=${tenant} AND ${scope} AND ${mode} ${history}
 )`;
  if (q.view === 'credit') {
    const [result] = await db.$queryRaw<any[]>`${base}, groups AS (
 SELECT shop,count(*)::int AS count,sum(remaining) AS balance,sum(advance+settled) AS paid,sum(total) AS amount,count(*) filter(where due)::int AS pending,bool_or(strpos(lower(code),${term})>0) found, max(seq) last FROM base GROUP BY shop
 ), filtered AS (
 SELECT * FROM groups WHERE (found OR strpos(lower(shop),${term})>0)
 ${q.filter === 'baki' ? Prisma.sql`AND pending>0` : q.filter === 'saaf' ? Prisma.sql`AND pending=0` : Prisma.empty}
 )
 SELECT (select count(*)::int from filtered) total,
 coalesce((select json_agg(f) from (select * from filtered order by last desc,shop limit ${take} offset ${skip}) f),'[]') items,
 json_build_object('all',count(*),'balance',coalesce(sum(balance),0),'paid',coalesce(sum(paid),0),'pending',coalesce(sum(pending),0)) stats FROM groups`;
    return { ids: [] as string[], ...result };
  }
  const rows = await db.$queryRaw<
    { ids: string[]; total: number; stats: Record<string, number>; items?: unknown[] }[]
  >`${base}, matches AS (
 SELECT * FROM base WHERE strpos(lower(concat_ws(' ',code,customer,shop,${invoices ? Prisma.sql`''` : Prisma.sql`concat_ws(' ',salesman,phone)`})),${term})>0
 ${q.status && q.status !== 'all' ? Prisma.sql`AND status=${q.status}` : Prisma.empty}
 ${q.payment && q.payment !== 'all' ? Prisma.sql`AND due=${q.payment === 'Udaar'}` : Prisma.empty}
 ${q.range && q.range !== 'all' ? Prisma.sql`AND "createdAt">=${since}` : Prisma.empty}
 )
 SELECT ARRAY(SELECT id FROM matches ORDER BY ${sort} "createdAt" ${direction},seq ${direction} LIMIT ${take} OFFSET ${skip}) ids,
 (SELECT count(*)::int FROM matches) total,
 json_build_object('all',count(*),'pending',count(*) filter(where status='pending'),'approved',count(*) filter(where status='approved'),'dispatched',count(*) filter(where status='dispatched'),'due',count(*) filter(where due),'revenue',coalesce(sum(total) filter(where status<>'cancelled'),0),'paid',coalesce(sum(advance+settled),0),'balance',coalesce(sum(remaining) filter(where due),0)
 ${q.view === 'profile' ? Prisma.sql`,'profit',coalesce(sum(profit),0)` : Prisma.empty}) stats FROM ${q.view === 'profile' ? Prisma.sql`matches` : Prisma.sql`base`}`;
  return rows[0];
}
